# Manual end-to-end test checklist (Spotify + Apple Music)

Run this before closing milestone M1. It covers the web app and the Android APK. YouTube Music is not part of it.

## Where to test

- Web: <https://main--playlister-app.netlify.app> (sign-in does not work on pull request previews).
- Android: the APK from the latest manual run of the "Android release" workflow (GitHub → Actions → Android release → the run's artifact).

## What you need

- A Spotify Premium account that is on the Spotify app's allowlist.
- A public Apple Music playlist link with more than 100 tracks. For G, use one with 300 or more.
- Spotify playlists with 50 or more and about 800 tracks.
- **Throwaway playlists** for anything that removes tracks (D). Do not turn on "Remove duplicates in target" on a playlist you care about until D passes.

## Recording results

Copy a section into a GitHub issue comment, change `[ ]` to `[x]` for what passed, and add notes under anything that did not. Note whether you ran it on web or Android.

## A. Connect

On a first start (a private window, or after Settings → Clear all data):

- [ ] The welcome screen shows "Move your playlists between services." → "Look around first" opens Home. Reload → the welcome screen does not come back.
- [ ] After "Clear all data" → "Clear everything" → the welcome screen shows with the toast "All data cleared", which covers neither button. "Connect a service" opens Connections.

Then, in Settings → Connections:

- [ ] Tap Connect on the Spotify card → sign-in opens in a popup, the popup closes by itself, the toast "Spotify connected" shows and the card says "Connected" with your account name.
- [ ] Reload the page → Spotify is still connected.
- [ ] Leave the app for more than an hour, then start a transfer → it runs without asking you to sign in again.
- [ ] Tap Disconnect → the dialog "Disconnect Spotify?" shows; confirm → the card says "Not connected". Connect again for the next sections.
- [ ] YouTube Music card → shows "Coming soon" and has no buttons.
- [ ] Apple Music card → shows "No sign-in needed" and "Read-only. Paste a public playlist link when copying."

## B. Spotify → Spotify copy

- [ ] New transfer → Spotify → a playlist with 50+ tracks → Spotify → "Create a new playlist", keep the name "<name> (copy)" → Start transfer → the progress screen shows "Read playlist", "Match tracks" and "Add to Spotify".
- [ ] When it ends → the title is "<name> (copy) is on Spotify" and Added equals the number of different playable tracks in the source.
- [ ] Tap "Open in Spotify" → the tracks are in the same order as the source.

## C. Re-sync

- [ ] Home → Linked playlists → the "Sync again" button on the link from B → the title is "<name> (copy) is up to date" and Added is 0.
- [ ] Tap "Back" on the result → Home. Web: the browser's back button does not return to the result. Android: the system back button leaves the app.
- [ ] History → open the link → "Copy to another playlist" → "Where should it go?" opens for the same source. Create a new playlist → both links stay in History.

## D. Merge and remove duplicates (throwaway playlists only)

Use the source and copy from B, or another pair you can lose. In Spotify, add 3 new tracks to the source and 2 tracks that are already in it (as duplicates). In the copy, duplicate 1 track that is not the last one.

- [ ] New transfer → the same source → Spotify → 'Update "<name> (copy)"' → the switch "Remove duplicates in target" is **off** by default. Turn it on → Start transfer.
- [ ] Result → Added 3 and "Removed 1 duplicate from the playlist."
- [ ] In Spotify → the duplicated track is there exactly once, in the place of its first copy, no other track is missing, the old tracks keep their order and the 3 new ones are at the end.
- [ ] Duplicate a track in the copy again, then "Sync again" → it is removed, because the link remembers the switch.
- [ ] Merge into an existing playlist: make a target that already holds some of a source's tracks, in its own order, including one song from a different release (the same recording, for example the single instead of the album version) → New transfer → "Pick another existing playlist" → choose it → only the missing songs are added at the end, the existing order is unchanged and the other release is not added a second time.
- [ ] Relinked track: repeat the duplicate removal with a track that Spotify swaps for another release in your country (usually an old or region-restricted one) duplicated in the target → exactly one copy is left. If you end up with two or none, note the track link.

## E. Apple Music → Spotify

- [ ] New transfer → Apple Music → paste the link → a preview shows the playlist's name and cover. It shows a track count only up to 100 tracks.
- [ ] Spotify → "Create a new playlist" → Start transfer → it completes and most tracks are matched, in the source's order.
- [ ] On the result, under "Not found", tap "Export ⤓" → "Download .csv" → you get a CSV listing the tracks that were not found. "Copy as text" copies the same list.

## F. Review

Use a playlist with obscure tracks, copied from Apple Music, with "Ask me about uncertain matches" on.

- [ ] After matching → "<n> tracks need a look" shows with "Review <n> tracks" and "Finish without reviewing", and nothing has been added yet.
- [ ] Tap "Review <n> tracks" → pick another match for one track with "Other match…" (or "Search…") and the search field, tap Skip on one, then "Done" or "Done reviewing (<n> skipped)" → the transfer continues.
- [ ] Result and playlist → your pick was added, the skipped track was not.
- [ ] "Sync again" on that link → the track you picked and the track you skipped are not asked about again.

## G. Resume

Copy from Apple Music with 300+ tracks: a Spotify → Spotify copy has no matching to interrupt.

- [ ] Reload the tab during "Match tracks" → the toast "Picked up where you left off" shows and the transfer carries on.
- [ ] Tap Pause → it stops; tap Resume → it carries on from the same count.
- [ ] Pause a "Sync again" transfer, go back to Home and tap "Sync again" on the same playlist → the paused transfer opens, and History → Runs lists no second one.
- [ ] Tap Cancel while a transfer is running → the dialog "Stop this transfer?" shows; tap Stop → "Home" opens and any tracks already added stay in the playlist.

## H. Errors

- [ ] Turn off the network during "Match tracks" (Apple Music source) → the transfer pauses with "You're offline. We'll retry when you're back. Nothing was lost."
- [ ] Web, still offline: Home and New transfer show "You're offline. Connected services will be back when you are."; it goes away when the network returns.
- [ ] Turn the network back on → it continues by itself (the longer you were offline, the longer this can take, up to 15 minutes), or at once when you tap Resume. No track is added twice.
- [ ] In Spotify, remove the app's access (account → Apps), wait an hour so that the current sign-in runs out, then tap "Sync again" → the toast "Reconnect Spotify to sync again." shows, Home shows "Your Spotify sign-in expired." with "Reconnect", and reconnecting lets the sync run.
- [ ] The same while a transfer is paused: tap Resume → it shows "Reconnect Spotify"; tap "Reconnect" and sign in → the transfer screen comes back and it carries on.
- [ ] If any step shows "Something went wrong" → "Details" (or "Error details" on the transfer screen) opens a sheet with the code and message, and "Copy details" copies them.

## I. Android APK

- [ ] Install the APK → it opens.
- [ ] Repeat A: sign-in returns to the app through `playlister://`, and after closing and reopening the app Spotify is still connected.
- [ ] Repeat B.
- [ ] Repeat E. "Download .csv" opens the share sheet with the CSV text.
- [ ] Switch to another app during a transfer, wait, and return → it paused while away and carries on.
- [ ] Leave the phone untouched during a transfer → the screen stays on.

## J. Large playlist

- [ ] Copy an 800-track Spotify playlist to Spotify → it completes with the expected Added count. Note how long it took: ______
