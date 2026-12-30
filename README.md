<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="96" alt="">

# Nibbit Pet

**A frog that sits on your desktop and looks after you.**

[![CI](https://github.com/codelabr/nibbit-pet/actions/workflows/ci.yml/badge.svg)](https://github.com/codelabr/nibbit-pet/actions/workflows/ci.yml)
![Windows 10 and 11, macOS 12 or newer](https://img.shields.io/badge/Windows%2010%2F11%20%C2%B7%20macOS%2012%2B-5d584f)
![20 languages](https://img.shields.io/badge/languages-20-5d584f)

<img src=".github/images/desktop.jpg" width="820" alt="The frog sitting on the top edge of a window, saying: You've been sitting a while. How about getting up to stretch your legs?">

</div>

Nibbit Pet waits for a good moment, asks you to get up and stretch, and grows a
lotus pond from the breaks you take. It never nags, and nothing is ever taken
away when you skip a break.

## What it does

- **Keeps you company.** It sits on your windows, hops from one to another, and
  watches flies go by.
- **Reminds you kindly.** It stays quiet during calls, films, games and
  presentations.
- **Grows a pond.** Breaks become buds, lotus flowers and seeds, and visitors
  come to stay.
- **Plays with you.** After a break, there is Leaf Hop: two minutes on the river.

<table>
  <tr>
    <td align="center" width="50%"><img src=".github/images/pond-day.jpg" alt="The lotus pond in the morning"><br>Your pond in the morning</td>
    <td align="center" width="50%"><img src=".github/images/pond-night.jpg" alt="The same pond at night, under the moon and stars"><br>The same pond at night</td>
  </tr>
  <tr>
    <td align="center"><img src=".github/images/leaf-hop.jpg" alt="The frog in mid-jump between lily pads on a river"><br>Leaf Hop</td>
    <td align="center"><img src=".github/images/reward.jpg" alt="The frog on its leaf, saying: Nice one, no reminder needed! +1 break"><br>Back from a break</td>
  </tr>
</table>

## Install

> [!NOTE]
> On Windows, get it from the Microsoft Store. The `.exe` and the `.dmg` are on
> their way; until they are out, you can [build it from source](#build-from-source).

| | Download | First open |
|---|---|---|
| **Microsoft Store** (Windows) | [Nibbit Pet in the Store](https://apps.microsoft.com/detail/9MXDZHC9C06Z). It keeps itself up to date. | It just opens. |
| **Windows** | The `.exe` from [Releases](https://github.com/codelabr/nibbit-pet/releases). Nothing to install: put it in a folder and run it. | If Windows says it *protected your PC*, click **More info**, then **Run anyway**. |
| **macOS** | The `.dmg` from [Releases](https://github.com/codelabr/nibbit-pet/releases). Drag the app into Applications. | If macOS *could not verify* it, click **Done**, then **System Settings › Privacy & Security › Open Anyway**. |

The warnings appear once, because those files are not code-signed yet.

## Use it

| Do this | And |
|---|---|
| Click the frog | It reacts. Not always kindly. |
| Drag the frog and let go | It flies |
| Drag the lily pad | The frog's home moves there |
| Double-click the lily pad | The big pond opens |
| Click the frog in the tray (the menu bar on a Mac) | Settings: reminders, size, colours, sound, language |
| Press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> | The frog hides, or comes back |

The app starts with your computer. You can turn that off in the settings.

## Privacy

No account, no ads, no tracking. What the frog knows stays on your computer: it
can tell whether you are using the computer, but never what you type.
[Read the privacy policy](PRIVACY.md).

## Build from source

You need Node 24 and Rust, and on Windows the Visual Studio C++ build tools.

```sh
git clone https://github.com/codelabr/nibbit-pet.git
cd nibbit-pet
npm install
npm run tauri dev
```

Tests, releases and how it all fits together are in [DEVELOPMENT.md](DEVELOPMENT.md).

## Feedback

Found a bug, or have an idea? [Open an issue](https://github.com/codelabr/nibbit-pet/issues).

## License

[Apache License 2.0](LICENSE). Copyright 2026 Codelabr. The license does not
cover the name "Nibbit Pet".
