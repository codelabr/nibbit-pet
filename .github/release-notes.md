A frog that sits on your desktop and rewards you for looking after yourself.

## Windows

Download **{exe}** and run it. There is nothing to install: it is one file, and
it can live anywhere you like (a folder of your own is better than Downloads).
It starts with Windows by itself; the tray icon turns that off.

**The first time you open it**, Windows may say *"Windows protected your PC"*.
The app is not code-signed yet, so Windows does not know it. Click
**More info**, then **Run anyway**. You will not be asked again for this file.

After that it keeps itself up to date: a new version is fetched quietly and put
in while you are away from the computer. The settings window can turn that off.

Your data stays on your computer, in `%APPDATA%\net.nibbit.pet`.

## macOS

Download **{dmg}**, open it, and drag **Nibbit Pet** into **Applications**. It
runs on Apple Silicon and Intel Macs with macOS 12 or newer, and lives in the
menu bar, not the Dock.

**The first time you open it**, macOS says it cannot check the app for
malicious software: it is not notarised by Apple. Click **Done**, then open
**System Settings › Privacy & Security**, scroll down to the line about
Nibbit Pet and click **Open Anyway**. You will not be asked again.

It keeps itself up to date the same way, as long as it is in Applications:
run straight from the dmg it cannot replace itself, and the settings say so.

Your data stays on your Mac, in `~/Library/Application Support/net.nibbit.pet`.

---

Version {version}. The `.sig` files and `latest.json` are for the app's
updater, and `{msix}` is the Microsoft Store package; you do not need them.
