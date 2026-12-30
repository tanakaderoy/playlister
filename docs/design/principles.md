# Design principles and voice

Playlister moves a music collection from one service to another. Transfers can take minutes (or days on the Google fallback), touch 800+ tracks and never succeed 100%. The design exists to make that feel **calm, honest and quick**.

Visual direction: **"Ink & Indigo"**. Neutral ink-grey surfaces, one indigo primary, generous whitespace, tabular numbers for every count. Service colors appear only as small dots and stripes next to the service name. There are no gradients, no glows, and no imitation of any streaming service's UI or logos.

## Principles

1. **Progress is the product.** Every long operation shows its phase, counts (`312 / 812`), a percentage bar and an honest ETA. Never show an indeterminate spinner for more than 2 s when a count is known.
2. **Nothing is lost, everything resumes.** Closing the app, losing the network or running out of quota pauses work. It never fails it. Say what was saved and when it continues.
3. **Show the doubt.** Matching is fuzzy. Low-confidence and unmatched tracks get a short review list. The user never has to read 800 rows; the app shows only the 20 that need a decision.
4. **Safe by default.** Updating an existing playlist only adds tracks. Duplicates already in the target are removed only when the user turns that option on. Anything destructive (disconnect, clear data, remove tracks) asks for confirmation and names what will happen.
5. **One primary action per screen.** Each screen has exactly one filled `primary` button. Everything else uses the secondary, ghost or text style.
6. **Mobile-first, desktop-generous.** Design at 360–430 px wide first. At `md` and above, use extra width for side-by-side panes (list + detail). Do not stretch rows to 1400 px.
7. **Quiet color.** Color carries meaning (status, focus, the primary action). Decoration is neutral. Service accents are ≤ 12 px dots or 3 px stripes, and always sit next to the service's name in text.
8. **Accessible as a baseline.** WCAG 2.2 AA contrast, 48 px touch targets, visible focus rings on web, screen-reader labels on every icon button, and reduced-motion support.

## Voice and tone

- **Plain and specific.** Use numbers and names: "Added 37 tracks to *Road Trip*", not "Success!".
- **Calm, never alarming.** Problems are stated as facts plus a next step. Avoid exclamation marks, except at most one on the done screen.
- **Second person, active voice, sentence case.** "Paste your cookie", not "Cookie Must Be Pasted".
- **No jargon in primary copy.** Say "sign-in cookie", not "SAPISID header". Put technical detail behind "Details".
- **Short.** Titles ≤ 40 characters. Body text ≤ 2 sentences. Buttons are a verb plus an object ("Start transfer", "Review 12 tracks").
- **Service names** are written exactly as **Spotify**, **YouTube Music** and **Apple Music**. Use the names only as text labels, with generic icons, never their logos.
- **Numbers** use tabular figures and thousands separators (`1,204`). Durations are written as `about 4 min`, `about 2 h`, or `continues tomorrow at 09:00`.

## Sample microcopy

### Connecting
| Context | Copy |
|---|---|
| Spotify connect button | **Connect Spotify** |
| While redirecting | Opening Spotify sign-in… |
| Connected row | Connected as *tanaka* · Disconnect |
| YouTube Music, cookie method (default) | **Paste sign-in cookie** · Fastest. Works with any size playlist. |
| YouTube Music, Google fallback | **Sign in with Google instead** · Slower: about 190 songs per day, continues automatically. |
| Cookie validating | Checking your cookie… |
| Cookie invalid | That cookie didn't work. Copy it again from a signed-in music.youtube.com tab. |
| Cookie expired (later) | Your YouTube Music cookie expired. Paste a new one to keep syncing. |
| Apple Music | Apple Music is read-only. Paste a public playlist link to copy from it. |
| Apple link invalid | That doesn't look like an Apple Music playlist link. It should start with music.apple.com/… |

### Matching
| Context | Copy |
|---|---|
| Phase label | Matching tracks |
| Progress line | Matched 312 of 812 · about 3 min left |
| Review CTA | **Review 14 tracks** |
| Review subtitle | 9 low confidence · 5 not found |
| Low confidence chip | Check match · 64% |
| Not found | No match found on YouTube Music |
| All matched | Every track matched. Nothing to review. |

### Syncing
| Context | Copy |
|---|---|
| Phase: reading | Reading *Late Night Jazz* from Spotify… |
| Phase: writing | Adding tracks to YouTube Music · 420 of 812 |
| Existing playlist detected | *Late Night Jazz* already exists on YouTube Music. We'll add the 37 missing tracks and skip 775 that are already there. |
| Backgrounded (web) | You can leave this tab open in the background. Progress is saved. |
| Backgrounded (Android) | Keeps running while the app is open. If you close it, we'll pick up where we left off. |
| Resumed | Picked up where you left off · 420 of 812 done |

### Quota paused
| Context | Copy |
|---|---|
| Banner title | Paused until tomorrow |
| Banner body | Google allows about 190 adds per day. 190 added today. The remaining 622 continue tomorrow at 09:00. |
| Banner action | **Switch to cookie method** (finishes in minutes) |
| Auto fallback notice | Cookie method stopped working, so we switched to Google sign-in. This will be slower. **Fix cookie** |

### Errors
| Context | Copy |
|---|---|
| Network | You're offline. We'll retry when you're back. Nothing was lost. |
| Rate limited | The service asked us to slow down. Retrying in 30 s… |
| Session expired | Your Spotify sign-in expired. **Reconnect** to continue. Progress is saved. |
| Playlist gone | We couldn't find that playlist. It may have been deleted or made private. |
| Unknown | Something went wrong on our side. **Try again** · Details |

### Done
| Context | Copy |
|---|---|
| Title | *Late Night Jazz* is on YouTube Music |
| Summary | Added 798 · Skipped 6 duplicates · 8 not found |
| Unmatched action | **Export not-found list** (copies as text / downloads .csv) |
| Secondary | Open playlist · Sync again later from History |
| Everything perfect | All 812 tracks copied. Nice! |
