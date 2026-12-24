# Nibbit Pet: privacy policy

Last updated: 24 December 2026

Nibbit Pet is a frog that sits on your desktop and reminds you to take breaks.
It has no account, no ads and no analytics. **What it knows about you stays on
your computer.** The developer receives nothing.

This policy covers the Microsoft Store version, the portable Windows version
and the macOS version.

## What it looks at while it runs

To pick a good moment and to find somewhere to sit, the app asks your computer
a few things. It uses the answers at once and does not save them.

| It checks | So that | It does not |
|---|---|---|
| How long ago the mouse or keyboard was last used | it knows whether you are at the computer | see which keys you press or what you type |
| Where the mouse pointer is | you can pick the frog up, and it can look your way | keep a record of it |
| Where windows are on the screen, and their size | the frog can sit on them | read their titles |
| Where the large blocks in the window you are using are (toolbars, pages, pictures) | the frog can sit on them too | read the text in them |
| Whether an app is fullscreen, or Windows is in a do-not-disturb state | it keeps out of the way | |
| Whether any app is using the microphone or camera | it stays quiet during a call | listen, watch, or use either one |
| Whether a video or music is playing | it does not interrupt a film | read what is playing |
| The small strip of screen under the frog, when it lands | the surface can bend a little | save the picture; it is gone when the bounce ends |
| The region set in your system | it knows whether to celebrate the Lunar New Year | use your location |

Sitting on blocks inside windows can be turned off in the settings. On macOS
the app asks for no permissions, and several of these checks are not made.

## What it saves on your computer

- Your settings.
- A daily summary: the times you first and last used the computer that day,
  how many minutes you were active and in which hours, and how many breaks and
  reminders there were. It is kept until you delete it.
- A log of breaks, reminders and quiet times, each with its time. It is kept
  for about 90 days.
- Your pond, and your scores in the Leaf Hop game.

Nothing in these files names an app, a window or a website.

They are kept here:

- **Microsoft Store version:** in the app's own package folder, under
  `%LOCALAPPDATA%\Packages`. Uninstalling the app deletes it. If you used the
  portable version first, the Store version goes on using that version's
  folder, and uninstalling leaves it there.
- **Portable Windows version:** `%APPDATA%\net.nibbit.pet` and
  `%LOCALAPPDATA%\net.nibbit.pet`.
- **macOS version:** `~/Library/Application Support/net.nibbit.pet`, with
  caches under `~/Library`.

If you used the portable version first, the Store version may start from the
data that is already there.

## What it sends

- **Microsoft Store version:** the app itself sends nothing. Microsoft Store
  installs and updates it.
- **Portable Windows and macOS versions:** about once a day the app asks GitHub
  whether there is a newer version, and downloads it if there is. GitHub then
  sees your IP address and the version you have, as with any download. You can
  turn this off in the settings, and then the app makes no requests at all.
  See [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

On Windows the app is drawn with Microsoft Edge WebView2, a part of Windows.
Microsoft may collect diagnostic data about it, following your Windows
settings. See the [Microsoft privacy statement](https://privacy.microsoft.com/privacystatement).

## Who it is shared with

Nobody. The developer never receives your data, so there is nothing to share
or sell.

## Your choices

You can see and delete everything the app has saved: quit the app and delete
the folders above. You can turn off reminders,
sitting on blocks, starting with the computer and, outside the Store, updates.

## Children

The app has nothing unsuitable for children and collects no information from
anyone, children included.

## Changes and contact

If this policy changes, the new version will be on this page with a new date.
Its [history](https://github.com/codelabr/nibbit-pet/commits/main/PRIVACY.md)
shows every change.

Questions: open an issue at
[github.com/codelabr/nibbit-pet/issues](https://github.com/codelabr/nibbit-pet/issues).
Issues are public, so please leave out anything private.
