//! The app updating itself (architecture, "Cập nhật"; plan M1-37).
//!
//! Read one file in the public repo, fetch quietly, put the new build in while
//! the person is away, never ask. The portable Windows exe and the macOS app;
//! the Store build is updated by the Store (`platform::packaged`).
//!
//! **What gets replaced** is the exe on Windows and the whole `.app` on macOS
//! (`Place`), where the update arrives as a `.app.tar.gz` and is unpacked as
//! soon as it has been checked, so that putting it in is the same two renames
//! as on Windows. On macOS the files beside the app are hidden ones
//! (`.Nibbit Pet.app.new`), because they sit in the Applications folder for as
//! long as the update waits, and a second frog in there would be a puzzle.
//! The app cannot replace itself straight out of the dmg, or from the
//! read-only copy Gatekeeper runs when it is opened where it was downloaded;
//! it then fetches nothing and the settings say to move it into Applications.
//!
//! The order of things, and why:
//!
//! 1. **Ask** two minutes after starting, then every 24 hours. Off in the
//!    settings means no network at all. A network error is silence: ask again
//!    tomorrow.
//! 2. **Fetch** beside the exe, as `<exe>.new`, through `.part` and a rename so
//!    a half-written file is never taken for a whole one. The plugin checks the
//!    minisign signature against the key built into the app before handing the
//!    bytes over, and it only ever offers a *higher* version — taking a bad
//!    build back is done by releasing a higher one.
//! 3. **Swap** when care says the person has been away three minutes and
//!    nothing is being asked (`Machine::may_update`). Care writes its state
//!    first, including when they left, so the new build still rewards the
//!    break. Windows lets a running exe be renamed but not deleted: the old
//!    one becomes `.old`, the new one takes its name.
//! 4. **Hand over, then wait.** The old build lets go of everything the new
//!    one needs — the single-instance lock, the shortcut, the frog on screen,
//!    the tray icon — starts the new one, and waits up to 20 seconds for it to
//!    set a named event, which it does once its frog page is up and listening
//!    (`care_ready`). Set: the old build exits. Not set: the new process is
//!    stopped, the names are put back, everything is taken back, and that
//!    version is never tried again.
//! 5. The new build deletes `.old` after ten minutes of running.
//!
//! On macOS the "named event" is a file in the temp folder
//! (`platform::ReadyEvent`); everything else above is the same.

use crate::care::Care;
use crate::platform;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

/// After starting, before the first question: nobody's start-up should wait
/// on the network.
const FIRST_ASK: Duration = Duration::from_secs(2 * 60);
const ASK_EVERY: Duration = Duration::from_secs(24 * 60 * 60);
/// How long the old build waits for the new one to say it is up.
const READY_WITHIN_MS: u32 = 20_000;
/// The new build keeps the old exe this long, in case it has to be put back
/// by hand.
const KEEP_OLD: Duration = Duration::from_secs(10 * 60);

/// `update.json` in the data folder.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct State {
    /// Fetched, checked, waiting beside the exe for the person to step away.
    pub pending: Option<Pending>,
    /// Versions that did not come up within 20 seconds. Never tried again.
    pub bad: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pending {
    pub version: String,
    pub file: PathBuf,
}

/// How this process was started, from its command line.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Started {
    /// `--updated-from 0.2.0`: the build this one replaced.
    pub updated_from: Option<String>,
    /// `--ready-event <name>`: set it once running properly.
    pub ready_event: Option<String>,
}

impl Started {
    pub fn parse<I: IntoIterator<Item = String>>(args: I) -> Self {
        let mut out = Self::default();
        let mut args = args.into_iter();
        while let Some(a) = args.next() {
            match a.as_str() {
                "--updated-from" => out.updated_from = args.next(),
                "--ready-event" => out.ready_event = args.next(),
                _ => {}
            }
        }
        out
    }
}

pub struct Updater {
    file: PathBuf,
    state: Mutex<State>,
    started: Started,
    /// The ready event was set (or there was none to set).
    told: AtomicBool,
}

impl Updater {
    pub fn new(dir: &Path, started: Started) -> Self {
        let file = dir.join("update.json");
        let state = std::fs::read_to_string(&file)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Self {
            file,
            state: Mutex::new(state),
            started,
            told: AtomicBool::new(false),
        }
    }

    /// Through the store, like every data file: stamped with the format
    /// version (or `migrate` takes it for an old file on every start), and
    /// not at all while a newer build's data is in the folder.
    fn save(&self) {
        let state = self.state.lock().unwrap().clone();
        let Ok(mut value) = serde_json::to_value(&state) else {
            return;
        };
        if let Some(o) = value.as_object_mut() {
            o.insert(
                "v".into(),
                serde_json::Value::from(crate::migrate::DATA_VERSION),
            );
        }
        let _ = crate::store::save(&self.file, &value);
    }

    /// The new build's half of the handshake: called once the frog page is
    /// listening, which is the moment "running properly" means anything.
    pub fn running(&self) {
        if self.told.swap(true, Ordering::SeqCst) {
            return;
        }
        let Some(name) = &self.started.ready_event else {
            return;
        };
        #[cfg(debug_assertions)]
        if std::env::var_os("NIBBIT_UPDATE_NO_READY").is_some() {
            crate::log("update: NIBBIT_UPDATE_NO_READY, not telling the old build");
            return;
        }
        let ok = platform::signal_ready(name);
        crate::log(&format!("update: told the old build we are up: {ok}"));
    }
}

/// The version this build is, or pretends to be in a development build
/// (`NIBBIT_VERSION_AS`), to try an update without making two releases.
fn current_version(app: &AppHandle) -> semver::Version {
    #[cfg(debug_assertions)]
    if let Some(v) = std::env::var("NIBBIT_VERSION_AS")
        .ok()
        .and_then(|v| semver::Version::parse(&v).ok())
    {
        return v;
    }
    app.package_info().version.clone()
}

/// Whether the exe can update itself at all: not from a Store package, and
/// not without a key to check signatures with.
fn able(app: &AppHandle) -> Result<(), &'static str> {
    if platform::packaged() {
        return Err("a Store package: the Store updates it");
    }
    if cfg!(not(any(windows, target_os = "macos"))) {
        return Err("not on this system");
    }
    #[cfg(target_os = "macos")]
    match platform::bundle() {
        None => return Err("not running from an .app"),
        Some(b) if platform::cannot_update_here(&b) => {
            return Err("running from the dmg or a moved copy: it needs to be in Applications")
        }
        Some(_) => {}
    }
    if pubkey(app).is_empty() {
        return Err("no update key built in yet (plan M1-36)");
    }
    Ok(())
}

fn pubkey(app: &AppHandle) -> String {
    #[cfg(debug_assertions)]
    if let Ok(k) = std::env::var("NIBBIT_UPDATE_PUBKEY") {
        return k;
    }
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .unwrap_or_default()
        .trim()
        .to_string()
}

/// What an update replaces, and what is started afterwards.
#[derive(Clone, Debug, PartialEq)]
struct Place {
    /// Renamed aside and replaced: the exe, or on macOS the `.app`.
    unit: PathBuf,
    /// Started once the new one is in. The same path before and after: on
    /// macOS it is inside the bundle, which keeps its name.
    run: PathBuf,
}

impl Place {
    fn of(exe: PathBuf) -> Self {
        #[cfg(target_os = "macos")]
        if let Some(app) = platform::bundle_of(&exe) {
            return Self {
                unit: app,
                run: exe,
            };
        }
        Self {
            unit: exe.clone(),
            run: exe,
        }
    }
}

pub fn start(app: AppHandle, care: Arc<Care>, enabled: impl Fn() -> bool + Send + 'static) {
    let up = app.state::<Arc<Updater>>().inner().clone();
    let place = match std::env::current_exe() {
        Ok(p) => Place::of(p),
        Err(e) => {
            crate::log(&format!("update: no exe path: {e}"));
            return;
        }
    };
    let exe = place.unit.clone();

    tidy(&up, &app, &exe);

    if let Err(why) = able(&app) {
        crate::log(&format!("update: off, {why}"));
        return;
    }

    std::thread::spawn(move || {
        let first = first_ask();
        let mut next_ask = Instant::now() + first;
        loop {
            std::thread::sleep(Duration::from_secs(5));
            if !enabled() {
                continue;
            }
            let pending = up.state.lock().unwrap().pending.clone();
            match pending {
                Some(p) if p.file.exists() => {
                    if care.may_update() {
                        swap(&app, &care, &up, &place, &p);
                    }
                }
                _ => {
                    if Instant::now() >= next_ask {
                        next_ask = Instant::now() + ASK_EVERY;
                        ask(&app, &up, &exe);
                    }
                }
            }
        }
    });
}

fn first_ask() -> Duration {
    #[cfg(debug_assertions)]
    if let Some(s) = std::env::var("NIBBIT_UPDATE_FIRST_S")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
    {
        return Duration::from_secs(s);
    }
    FIRST_ASK
}

/// At start: forget a pending update that is no longer newer than us, delete
/// a half-fetched file, and — when this build is the one that took over —
/// delete the old exe after a while.
fn tidy(up: &Updater, app: &AppHandle, exe: &Path) {
    remove_any(&sibling(exe, "new.part"));
    let current = current_version(app);
    let stale = {
        let mut s = up.state.lock().unwrap();
        match &s.pending {
            Some(p)
                if semver::Version::parse(&p.version).map_or(true, |v| v <= current)
                    || !p.file.exists() =>
            {
                let file = p.file.clone();
                s.pending = None;
                Some(file)
            }
            _ => None,
        }
    };
    if let Some(file) = stale {
        remove_any(&file);
        up.save();
    }
    if let Some(from) = &up.started.updated_from {
        crate::log(&format!("update: now {current}, was {from}"));
        let old = sibling(exe, "old");
        std::thread::spawn(move || {
            std::thread::sleep(KEEP_OLD);
            remove_any(&old);
        });
    }
}

/// `nibbit-pet.exe` → `nibbit-pet.exe.new`; on macOS `Nibbit Pet.app` →
/// `.Nibbit Pet.app.new`, hidden in Finder.
fn sibling(exe: &Path, ext: &str) -> PathBuf {
    let mut name = std::ffi::OsString::new();
    if cfg!(target_os = "macos") {
        name.push(".");
    }
    name.push(exe.file_name().unwrap_or_default());
    name.push(".");
    name.push(ext);
    exe.with_file_name(name)
}

/// A file on Windows, a folder (an `.app`) on macOS.
fn remove_any(path: &Path) {
    if path.is_dir() {
        let _ = std::fs::remove_dir_all(path);
    } else {
        let _ = std::fs::remove_file(path);
    }
}

/// The checked download, put beside the app as `.new`, whole or not at all.
/// On Windows the bytes are the exe. On macOS they are a `.app.tar.gz`,
/// unpacked into a hidden folder and then renamed, so a half-unpacked app is
/// never taken for a whole one.
fn put_new(exe: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let new = sibling(exe, "new");
    let part = sibling(exe, "new.part");
    remove_any(&part);
    remove_any(&new);
    #[cfg(target_os = "macos")]
    {
        use std::io::Write;
        std::fs::create_dir_all(&part)?;
        let mut tar = std::process::Command::new("/usr/bin/tar")
            .arg("-xzf")
            .arg("-")
            .arg("-C")
            .arg(&part)
            .stdin(std::process::Stdio::piped())
            .spawn()?;
        tar.stdin.take().expect("piped").write_all(bytes)?;
        let status = tar.wait()?;
        let unpacked = std::fs::read_dir(&part)?
            .filter_map(Result::ok)
            .map(|e| e.path())
            // `._Name.app` is the metadata a Mac's tar can add beside it.
            .find(|p| {
                p.extension().is_some_and(|e| e == "app")
                    && !p
                        .file_name()
                        .is_some_and(|n| n.to_string_lossy().starts_with("._"))
            });
        let result = match (status.success(), unpacked) {
            (true, Some(app)) => std::fs::rename(app, &new),
            _ => Err(std::io::Error::other(
                "the update did not unpack to an .app",
            )),
        };
        remove_any(&part);
        result
    }
    #[cfg(not(target_os = "macos"))]
    {
        std::fs::write(&part, bytes).and_then(|_| std::fs::rename(&part, &new))
    }
}

fn ask(app: &AppHandle, up: &Arc<Updater>, exe: &Path) {
    let current = current_version(app);
    let bad = up.state.lock().unwrap().bad.clone();
    let result = tauri::async_runtime::block_on(fetch(app, current.clone(), bad));
    match result {
        Ok(None) => crate::log(&format!("update: {current} is the newest")),
        Ok(Some((version, bytes))) => {
            let new = sibling(exe, "new");
            match put_new(exe, &bytes) {
                Ok(()) => {
                    crate::log(&format!("update: {version} fetched and checked, waiting"));
                    up.state.lock().unwrap().pending = Some(Pending { version, file: new });
                    up.save();
                }
                Err(e) => {
                    // Usually an exe somewhere it cannot write beside itself.
                    crate::log(&format!("update: cannot write beside the exe: {e}"));
                }
            }
        }
        Err(e) => crate::log(&format!("update: {e}")),
    }
}

async fn fetch(
    app: &AppHandle,
    current: semver::Version,
    bad: Vec<String>,
) -> Result<Option<(String, Vec<u8>)>, String> {
    let agent = format!("NibbitPet/{}", app.package_info().version);
    #[cfg_attr(not(debug_assertions), allow(unused_mut))] // changed only by the test URL below
    let mut b = app
        .updater_builder()
        .timeout(Duration::from_secs(120))
        .header("User-Agent", agent)
        .map_err(|e| e.to_string())?
        .pubkey(pubkey(app));
    #[cfg(debug_assertions)]
    if let Some(url) = std::env::var("NIBBIT_UPDATE_URL")
        .ok()
        .and_then(|u| u.parse::<tauri::Url>().ok())
    {
        b = b.endpoints(vec![url]).map_err(|e| e.to_string())?;
    }
    // Strictly higher, and never one that already failed to come up.
    let b = b.version_comparator(move |_, release| {
        release.version > current && !bad.contains(&release.version.to_string())
    });
    let Some(update) = b
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
    else {
        return Ok(None);
    };
    // `download` checks the signature before it returns anything.
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    Ok(Some((update.version.clone(), bytes)))
}

fn swap(app: &AppHandle, care: &Care, up: &Updater, place: &Place, p: &Pending) {
    crate::log(&format!("update: away, putting {} in", p.version));
    care.save();

    let exe = place.unit.as_path();
    let old = sibling(exe, "old");
    // Left over from the last update, if its ten minutes never came.
    remove_any(&old);
    if let Err(e) = std::fs::rename(exe, &old) {
        crate::log(&format!("update: cannot move the running exe aside: {e}"));
        return;
    }
    if let Err(e) = std::fs::rename(&p.file, exe) {
        let _ = std::fs::rename(&old, exe);
        crate::log(&format!("update: cannot put the new exe in place: {e}"));
        return;
    }

    let name = format!("Local\\NibbitPet-ready-{}", std::process::id());
    let Some(event) = platform::ReadyEvent::create(&name) else {
        put_back(exe, &old, &p.file);
        crate::log("update: no event to wait on, put the old exe back");
        return;
    };

    care.hand_over(true);
    crate::step_aside(app, true);
    crate::log("update: stepped aside, starting the new build");
    let current = app.package_info().version.to_string();
    let mut cmd = std::process::Command::new(&place.run);
    cmd.args(["--updated-from", &current, "--ready-event", &name]);
    #[cfg(debug_assertions)]
    cmd.env_remove("NIBBIT_VERSION_AS");
    let child = cmd.spawn();

    crate::log("update: started, waiting for it");
    let mut child = match child {
        Ok(c) => c,
        Err(e) => {
            crate::log(&format!("update: could not start the new exe: {e}"));
            take_back(app, care, up, exe, &old, p);
            return;
        }
    };

    if event.wait(READY_WITHIN_MS) {
        crate::log(&format!("update: {} is up, leaving", p.version));
        up.state.lock().unwrap().pending = None;
        up.save();
        app.exit(0);
        return;
    }

    crate::log(&format!(
        "update: {} did not come up in 20 s, keeping {current}",
        p.version
    ));
    let _ = child.kill();
    let _ = child.wait();
    take_back(app, care, up, exe, &old, p);
}

/// The new build did not come up: the old exe gets its name back, this
/// process takes back what it let go of, and that version is struck off.
fn take_back(app: &AppHandle, care: &Care, up: &Updater, exe: &Path, old: &Path, p: &Pending) {
    put_back(exe, old, &p.file);
    remove_any(&p.file);
    {
        let mut s = up.state.lock().unwrap();
        s.pending = None;
        if !s.bad.contains(&p.version) {
            s.bad.push(p.version.clone());
        }
    }
    up.save();
    care.hand_over(false);
    crate::step_aside(app, false);
}

/// The new exe back to `.new`, the old one back to its name. A process that
/// was just stopped can hold its file for a moment, so this tries for a while.
fn put_back(exe: &Path, old: &Path, new: &Path) {
    for _ in 0..50 {
        if std::fs::rename(exe, new).is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if let Err(e) = std::fs::rename(old, exe) {
        crate::log(&format!("update: could not put the old exe back: {e}"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_command_line_says_who_we_replaced() {
        let args = [
            "nibbit-pet.exe",
            "--updated-from",
            "0.2.0",
            "--ready-event",
            "Local\\x",
        ];
        let s = Started::parse(args.map(String::from));
        assert_eq!(s.updated_from.as_deref(), Some("0.2.0"));
        assert_eq!(s.ready_event.as_deref(), Some("Local\\x"));
        let plain = Started::parse(["nibbit-pet.exe", "--autostart"].map(String::from));
        assert_eq!(plain, Started::default());
    }

    #[test]
    #[cfg(windows)]
    fn files_sit_beside_the_exe() {
        let exe = Path::new(r"C:\Apps\nibbit-pet.exe");
        assert_eq!(
            sibling(exe, "new"),
            Path::new(r"C:\Apps\nibbit-pet.exe.new")
        );
        assert_eq!(
            sibling(exe, "old"),
            Path::new(r"C:\Apps\nibbit-pet.exe.old")
        );
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn on_a_mac_the_app_is_replaced_and_its_neighbours_are_hidden() {
        let exe = PathBuf::from("/Applications/Nibbit Pet.app/Contents/MacOS/nibbit-pet");
        let place = Place::of(exe.clone());
        assert_eq!(place.unit, Path::new("/Applications/Nibbit Pet.app"));
        assert_eq!(place.run, exe);
        assert_eq!(
            sibling(&place.unit, "new"),
            Path::new("/Applications/.Nibbit Pet.app.new")
        );
    }

    /// The real unpacking, against a tarball made the way the release makes
    /// one (`tar -czf x.app.tar.gz "Nibbit Pet.app"`).
    #[test]
    #[cfg(target_os = "macos")]
    fn an_app_tarball_is_unpacked_beside_the_app() {
        let dir = std::env::temp_dir().join(format!("nib-unpack-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let src = dir.join("src/Nibbit Pet.app/Contents/MacOS");
        std::fs::create_dir_all(&src).unwrap();
        std::fs::write(src.join("nibbit-pet"), b"new build").unwrap();
        let tgz = dir.join("x.tar.gz");
        let ok = std::process::Command::new("/usr/bin/tar")
            .args(["-czf"])
            .arg(&tgz)
            .arg("-C")
            .arg(dir.join("src"))
            .arg("Nibbit Pet.app")
            .status()
            .unwrap();
        assert!(ok.success());
        let installed = dir.join("Applications/Nibbit Pet.app");
        std::fs::create_dir_all(&installed).unwrap();
        put_new(&installed, &std::fs::read(&tgz).unwrap()).unwrap();
        let new = sibling(&installed, "new");
        assert_eq!(
            std::fs::read(new.join("Contents/MacOS/nibbit-pet")).unwrap(),
            b"new build"
        );
        assert!(!sibling(&installed, "new.part").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_state_survives_a_round_trip_and_old_files() {
        let dir = std::env::temp_dir().join(format!("nib-up-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let up = Updater::new(&dir, Started::default());
        *up.state.lock().unwrap() = State {
            pending: Some(Pending {
                version: "0.2.1".into(),
                file: dir.join("x.new"),
            }),
            bad: vec!["0.2.0".into()],
        };
        up.save();
        let again = Updater::new(&dir, Started::default());
        assert_eq!(*again.state.lock().unwrap(), *up.state.lock().unwrap());
        // Stamped, or migrate would back the folder up on every start.
        let text = std::fs::read_to_string(dir.join("update.json")).unwrap();
        assert!(text.contains(r#""v": 1"#), "{text}");
        // A file from a build that knew fewer fields still loads.
        std::fs::write(dir.join("update.json"), r#"{"bad":["0.1.9"]}"#).unwrap();
        let older = Updater::new(&dir, Started::default());
        assert_eq!(older.state.lock().unwrap().bad, vec!["0.1.9".to_string()]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
