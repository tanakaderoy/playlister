# Playlister user guide

Playlister copies a playlist from one music service to another, and brings the copy up to date later. This version works with Spotify and Apple Music. YouTube Music is coming next.

You can use it [in your browser](https://playlister-app.netlify.app) or with the [Android app](https://github.com/tanakaderoy/playlister/releases/latest). Each keeps its own sign-in and history.

The first time you open Playlister, a welcome screen offers **Connect a service** or **Look around first**. It doesn't come back once you've chosen, unless you clear all data.

## 1. Connect Spotify

You need Spotify Premium, and the app's owner must add your Spotify account to the app's allowlist first. Spotify allows 5 people. Send the owner the name and email of your Spotify account.

1. Open **Settings → Connections**.
2. On the Spotify card, tap **Connect**.
3. Sign in to Spotify and agree. If nothing opens in your browser, allow pop-ups for this site.

The card then shows **Connected** and your name. Your sign-in stays on this device. To remove it, tap **Disconnect**. Your linked playlists stay saved.

## 2. YouTube Music (coming next)

You can't connect YouTube Music yet. It shows as **Coming soon**.

## 3. Copy from Apple Music

Apple Music needs no sign-in. You can copy **from** it, not to it, and the playlist must be public.

1. In Apple Music, open the playlist → **Share** → **Copy link**.
2. In Playlister, tap **New transfer** and choose **Apple Music**.
3. Paste the link into **Playlist link**. It should start with `music.apple.com/`.
4. Check the preview, then tap **Next**.

## 4. Start a transfer

Tap **New transfer** and follow the 5 steps:

1. **Copy from:** Spotify or Apple Music.
2. **Choose a playlist**, or paste an Apple Music link.
3. **Copy to:** Spotify. You can also copy from Spotify to Spotify.
4. **Where should it go?**
   - **Update** a playlist: offered when Playlister finds your earlier copy, or a playlist of yours with the same name. It adds only the missing songs, at the end. Your order stays, and nothing else is removed.
   - **Create a new playlist:** makes a new, private playlist with the name you type.
   - **Pick another existing playlist:** adds the missing songs to a playlist you choose.
5. **Ready to copy:** check the summary, then tap **Start transfer**.

On the last step you can set:

- **Remove duplicates in target** (only for an existing playlist). It is off unless you turn it on. When off, duplicates that are already there are left alone. When on, extra copies are removed from the playlist you copy into.
- **Ask me about uncertain matches.** It starts the way you set it in **Settings**, where it is on at first.

A song that appears twice in the source is added once. For songs that are greyed out in the source, and for files stored only on your computer or phone, Playlister looks for another version on Spotify. If there is none, they are listed under **Not found**.

**While it runs:** you can leave the screen. In a browser, keep the tab open. It can be in the background. On Android, keep Playlister open: if you switch away, the transfer pauses and carries on when you come back. If you close Playlister, it picks up where it left off the next time you open it. One transfer at a time can write to Spotify.

**When it's done** you see how many songs were **Added**, **Already there** and **Not found**. Tap **Export ⤓** to copy or download the list of songs that weren't found. Tap **Open in Spotify** to see the playlist.

## 5. Review uncertain matches

When you copy from Apple Music, Playlister searches Spotify for each song. If it isn't sure about some, and you asked to be asked, it stops **before adding anything**.

Tap **Review … tracks**. For each song:

- **Use this** takes the suggested song.
- **Other match…** or **Search…** lets you find a different one.
- **Skip** leaves it out.
- **Undo** changes your mind.

The **⋯** menu has **Accept all ≥ 70%** and **Skip all remaining**. When you're finished, tap **Done** (or **Done reviewing**).

In a hurry? Tap **Finish without reviewing**. Likely matches are added as suggested, and songs with no match are skipped.

Your picks and skips are remembered, so you aren't asked about them again.

## 6. Sync again from History

Songs you add to the source later don't move by themselves. To bring the copy up to date:

1. Open **History**. **Linked** lists your copied playlists, and **Runs** lists each transfer.
2. Tap the **Sync again** button (circular arrows) next to a playlist. It is on **Home** too.

It adds the new songs to the same playlist, with the same options as last time. So if you turned on **Remove duplicates in target**, it stays on. Songs you removed from the source stay in the copy.

If that playlist already has a transfer that isn't finished, **Sync again** opens it instead of starting another one. Finish it or cancel it first. **Runs** lists every unfinished transfer; **Home** shows the latest one.

Open a linked playlist to use these:

- **Copy to another playlist:** copies the same source into a playlist you choose or create. The first link stays, so you can sync both.
- **Remove link:** removes it from the list. No playlist is deleted. Finish or cancel its transfer first.

If you removed the copy from your Spotify library, **Sync again** says so. Start a new transfer instead.

## 7. "Paused until tomorrow"

This message belongs to Google's daily limit for YouTube Music, so you won't see it in this version.

Spotify has limits too. If you reach one, you'll see **Spotify asked us to slow down** or **Spotify's limit was reached**, sometimes with a time to continue. Your progress is saved. Wait, then tap **Resume**. If a time is shown, Playlister also carries on by itself once it has passed, while the app is open or the next time you open it.

## 8. Troubleshooting

**"Couldn't connect to Spotify", or "Your Spotify account isn't on this app's allowlist" (error 403).** Ask the app's owner to add your account. Check that you have Premium and signed in with that account. In a browser, allow pop-ups.

**"Your Spotify sign-in expired."** Tap **Reconnect** and sign in again. Your linked playlists and progress are saved. If a transfer stopped for this, open it and tap **Reconnect** there: you're brought back and it carries on.

**You're offline.** Nothing is lost. In a browser, **Home** and the **New transfer** steps show **You're offline. Connected services will be back when you are.** A running transfer pauses and continues when you're back online. If it doesn't, tap **Resume**. Anything else that failed, try again.

**"Something went wrong."** Tap **Details** on the message, or **Error details** on the transfer screen, then **Copy details** to send them to the app's owner.

**"Storage is almost full."** In a browser, **Settings** shows this when the saved data gets large. Tap **Clear match cache**.

**"This playlist is private or no longer exists."** Make the Apple Music playlist public, then copy its link again.

**"Apple Music isn't responding right now."** Try again in a minute.

**"A playlist with this name already exists."** Choose **Update**, or type another name.

**"This browser can't run transfers safely."** Update your browser or use another one.

**Matches look wrong again and again.** Open **Settings → Clear match cache**. The next sync searches for every song again, and forgets your earlier picks and skips.

**Start over.** Open **Settings → Clear all data → Clear everything**. This disconnects Spotify and deletes history, links and saved progress on this device. Your playlists aren't touched, and the welcome screen comes back. If a transfer still has removed songs to put back, let it finish or cancel it first.

## What is kept on your device

Your Spotify sign-in, your settings, linked playlists, your last 50 transfers, saved progress and the matches already found. There is no Playlister account and no server database. To remove it all, use **Clear all data** in Settings, or clear this site's data in your browser.
