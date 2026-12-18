# Changelog

Newest first. `npm run release` adds the entry for a version, falling back to the
commit subjects and ids since the previous tag — so write the section by hand
before releasing if you want prose instead. See [Releasing](README.md#releasing).

## 0.28.0 — 2026-12-18

- chore: update dependencies and the release action (f4601c7)
- fix: open the manual from under the resources folder (611cfee)
- test(unit): restore the environment in place after each emulator test (d698df4)
- fix: address the German save branch notice formally (d810a8a)
- refactor: keep channel state out of the RomM save type (35c69e5)
- fix: warn when a launch push is kept as a branch (a87c317)
- feat: support RomM 5.5.2 (d844aef)
- fix: hold a snapshot only when the bytes match (80fa081)
- feat: sync saves through RomM channels (36f1363)

## 0.27.0 — 2026-12-06

- chore: update the dependencies (a24aab2)
- fix: match earned achievements by badge (5a735aa)
- fix: never launch a PDF manual (fba7ccc)
- fix: verify zipped files of multi-file games (04c491e)
- feat: file folder saves under a rommix slot (793106d)
- chore: update the dependencies (146bd68)
- feat: list BIOS files for three more systems (cfd5346)
- fix: correct the Dreamcast BIOS list (e7633f3)
- feat: sync 3DS saves by title id (922dd39)
- test(app): cover the Play on RomM chooser (5840ecb)
- feat: merge the RomM play buttons into one (c4a277c)
- fix: keep the last update check across restarts (4284daa)

## 0.26.0 — 2026-11-24

- fix: draw test:app on Xvfb in a Wayland session (cee8ac4)
- fix: keep no CHD sectors when the header has no SHA-1 (5523285)
- feat: choose the PS2 memory card from PCSX2's settings (cfafadc)
- fix: keep only the CHD sectors that were read (978e757)
- fix: ship the interface fonts with RomMix (d30285e)
- chore: update the dependencies (e21827d)
- feat: read the PS2 and PSP serial from a CHD image (487da41)
- feat: add RPCS3 for the PS3 (8ae674e)
- feat: sync PS2 saves from a PCSX2 folder card (0499d97)

## 0.25.0 — 2026-11-19

- test(app): expect the AppImage picker beside Flathub (b696b61)
- test(app): look for saves and states in the per-core folders (48901a4)
- fix: wait for the part-file to close after a failed transfer (3c81324)
- feat: open RomM's own player from a game's page (2edf227)
- fix: land pulled states where RetroArch loads them (301e0ac)
- feat: add a file picker for emulator AppImages (924d398)
- fix: keep a press in the row the highlight is sliding into (8a46c6d)
- chore: update the dependencies (c3c48b5)
- fix: add a setting to accept self-signed certificates (5dac2ff)
- test(app): wait for the scroll to settle after each press (1febe4c)
- feat: keep cover proportions on shelves and grids (63b255a)
- chore(deps): bump softprops/action-gh-release (b07b618)

## 0.24.0 — 2026-11-07

- fix: name the current exit setting in the Eden note (a4b0fe5)
- test(schema): check the types against RomM 5.3.0 to 5.4.1 (96ea48c)
- chore: drop the agent workflow files (2cf068b)
- fix: keep Eglantine saves out of Eden's tree (f8990ce)
- docs: record switch2 and tooling follow-ups for triage (99f08ab)
- fix: give an unreadable .nup no title id rather than its name's (e31a9da)
- fix: find Eglantine saves under Eden's folder on pre-rename builds (e38664c)
- docs: tick off switch2 ticket 04 (7245048)
- feat: sync Switch 2 saves from the .nup title id (d4d844f)
- docs: tick off switch2 ticket 03 (ff251d7)
- feat: drive Eglantine for the Nintendo Switch 2 (746158c)
- docs: tick off switch2 tickets 01 and 02 (d8fb910)
- refactor: build every title id pattern from one source (2040d3f)
- feat: recognise the Nintendo Switch 2 as a system (ea26593)
- refactor: declare the title id prefix on the system (83dc352)
- feat: add scratch work for Nintendo Switch 2 support and Eglantine emulator integration (f0a0d5e)
- docs: add project glossary and ADR for Switch 2 system ID (70d2542)
- docs: add agent guidelines and documentation for issue tracking, triage, and domain models (9bf4e2d)
- feat: switch save and state sync separately (b5d59c6)
- feat: choose the RetroArch core per system (a2952fe)
- fix: run RetroDECK PS3 disc images with RPCS3 (66bcd71)

## 0.23.0 — 2026-11-02

- chore: update the dependencies (0e3760b)
- test(unit): fix a flaky downloads queued pause test (fe62c91)
- feat: download new game files (721f2bb)
- fix: drop the PPSSPP save state reason (82e0651)
- feat: sync PPSSPP saves by the disc id in an ISO or CSO (b5a500c)
- test(app): confirm goTo opened the section (1c5675d)
- test(unit): fix a flaky downloads restart test (7dc8394)
- test(unit): fix a flaky downloads promote test (7d4a6e4)
- test(unit): fix a flaky downloads pause test (25d5814)
- chore: update the dependencies (6d42a53)
- fix: give unreadable Wii discs their own sync message (e9fe4ae)
- feat: sync a Wii game's save out of Dolphin's NAND (d61ec11)
- fix: walk back along a row's buttons before leaving it (e6694fa)

## 0.22.0 — 2026-10-25

- test(app): hold the slow game while the queue scenarios catch it (227d306)
- fix: sync the save states standalone Dolphin writes (1370625)
- feat: show which version is the default and who chose it (061e76a)
- fix: ignore the pads while the guide button is held (a58220f)
- fix: let a pushed stick pick the active pad before any press (bf2486f)

## 0.21.0 — 2026-10-24

- feat: show the installed version of a downloaded emulator (7e82d9b)
- fix: ignore the pads while the Steam menu has the focus (9c809fd)
- fix: report Dreamcast saves in RetroArch as unsyncable (e6cf36e)
- fix: sync the Dreamcast VMU Flycast actually writes (3eacaa5)
- test(app): wait for the game to load before downloading it (c1725b5)
- fix: launch the disc image of a PS2 game rather than its cue (15c0930)
- fix: name the save folder of every core RomMix loads (481f2ab)
- fix: give EmuDeck a row for every core it installs (b3c8cf7)
- fix: return the highlight to the card it was opened from (2bbd93d)
- chore: update the dependencies (cf56f66)
- feat: drop Xemu for the original Xbox (a82542c)
- feat: add Xemu for the original Xbox (7d2bf49)
- feat: add Xenia Canary for the Xbox 360 (f5b25b7)
- fix: let a lone controller steer before any press (355061f)
- fix: list every controller in the system check (990e55e)
- fix: read every connected controller (68697e0)
- docs: stop requiring a log on the bug form (2b38d66)

## 0.20.0 — 2026-09-30

- fix: stop the achievements tab blanking the screen (a8e90b1)
- fix: keep the library's filters when coming back from a game (450da16)
- ci: give the app suite its own screen wherever it runs (8889ede)
- feat: show the account's picture and the permissions it lacks (14dc14c)
- refactor: allow only the emulator descriptor shapes the code honours (3f39b87)
- fix: refuse a name that reaches out of its folder through a link (7bad180)
- test(unit): pin RetroDECK's component tables to each other (fd05230)
- chore: update the dependencies (d9aa111)
- feat: accept the RomMix settings as flags in rommix-steam.sh (7552e73)

## 0.19.0 — 2026-09-25

- fix: flag the favourites collection when creating it (08d02c4)
- fix: map systems to the platform slugs RomM uses (42bc075)
- fix: resolve shadPS4 saves under its per-user home directory (213434f)
- fix: stop routing Jaguar CD to virtualjaguar (7bc3dff)
- fix: correct the wrong libretro library names (e2fe404)
- fix: add the missing libretro cores to the library name table (635283c)
- test(unit): cover the four rules REVIEW.md left unpinned (e24259b)
- fix: let the manual reach the frame it is drawn in (db81b2f)
- feat: add a canary channel behind ROMMIX_CANARY (c79219c)
- fix: act on the full-codebase review (0da6593)
- docs: correct the README where it describes the app wrongly (e0d068f)
- chore: ignore the vendored skills in every worktree (37a23aa)

## 0.18.0 — 2026-09-19

- docs: record why the full-library mirror is not done (51a210e)
- fix: open the theme picker only on arrival in Settings (5878fa9)
- fix: act on the code and architecture review (95310e2)
- test(app): point the pointer at rows below the fold (caf2cbb)
- feat: add a high-contrast theme (1e1d6c2)
- feat: add the Lamplight, ZX Spectrum, Macintosh and Amiga themes (101ab99)
- feat: add the Atari 2600, Commodore 64 and Virtual Boy themes (ce6e108)
- feat: leave the Collections button its mark alone (99f9d63)
- feat: drop the Back button from a game's page (653cdae)
- feat: open a game's manual full screen (8add4d1)
- feat: say whether an achievement is earned, rather than drawing it faintly (c2720a7)
- feat: refresh RetroAchievements when a session ends (2336dc9)
- feat: thin the line under a game's title (c90e48b)
- refactor: keep a game's tab styles in one file (08e5b19)
- feat: add the Achievements tab to a game's page (c60361e)
- feat: show the time played beside the time to beat (bbce051)
- docs: name the manual on the landing page (2bdf6d0)
- feat: add the Manual tab to a game's page (d61a693)
- test(app): check the theme's colours reach the page (4fdf318)
- test(unit): check what a theme may not leave to midnight (a342c82)
- feat: add the Mega Drive, Super Famicom and GameCube themes (51f84eb)

## 0.17.0 — 2026-09-14

- test(app): cover the drives panel and the theme picker (68ddeed)
- test(unit): tie the theme list to the stylesheets (a68deb4)
- test(unit): cover the check on the room left (bed3855)
- test(unit): cover the power actions (061cebd)
- fix: divide the quit dialog with a rule instead of a label (95f0405)
- fix: apply the interface scale in the demo (a823aee)
- fix: draw the arcade theme's scan lines as a tube would (ba5ab4a)
- feat: open the theme picker from the notice (8a3c177)
- test(app): seed a dismissed themes notice (1c0aff7)
- feat: offer the machine's own power actions when quitting (7f1b1b7)
- feat: say how much room is left where games go (3a00b9e)
- feat: add a theme setting with nine palettes (0afd872)
- fix: keep a dialog's heading and buttons in view (0c6addb)

## 0.16.0 — 2026-09-12

- test(app): spend each direction once per standing place (8663d9a)
- feat: pick a platform's emulator from a list (98f9a65)
- feat: collapse the rows of the emulator list (153dae4)
- feat: collapse the BIOS screen's platform sections (522ce0b)
- feat: add BIOS requirements for three more systems (0480eaa)
- fix: correct BIOS file names and add six systems (f8bfc9a)
- feat: route twenty-one more platforms to RetroArch (3cc7555)
- fix: stop unpacking arcade romsets (33d44cd)
- docs: describe emulator support without counting it (a06319b)
- fix: scale the save transfer bar to percent (c522fdd)

## 0.15.0 — 2026-09-12

- test(app): wait for the state before reading it off the disk (3bb8360)
- docs: shorten CONTRIBUTING.md (afa9027)
- test(unit): add useRomPages coverage (4a74b68)
- chore: update the dependencies (34837cf)
- refactor: split the focus context and unify the two paging hooks (9b60608)
- test(unit): cover the refusals and the cleanups nothing ran (3e35343)
- refactor: move the navigation history and tile rules out of components (499ef60)
- fix: close the findings a re-read of the review confirmed (5520624)
- fix: say why a rejected server sent the user back to the form (a14b8bb)
- fix: work through a full code review of the codebase (befd3a7)
- fix: keep a press sideways inside its own row (63bf084)
- fix: let a server with an unnumbered version connect (5224d5a)
- fix: reword the interface copy (f4f9b30)
- refactor: gather the two wizards under one folder (88fe802)
- feat: install an emulator page by page (5d114d9)
- test(app): answer the emulator question in the download scenarios (415e687)
- feat: ask about installing an emulator before a download (fb22147)

## 0.14.0 — 2026-09-10

- docs: record that Argosy writes to the shared save slot (270c752)
- chore: rework the update skill's voice and cycle (ec470d3)
- feat: group a game's versions into one tile (84baf61)
- docs: settle how a save checkpoint would be made and restored (5a2b19e)
- feat: add a progress bar for save and state transfers (c91640e)
- chore: vendor the caveman skills (d6fea86)
- chore: take the screenshots on release and drop npm start (fa03a8e)
- refactor: share one headless launcher between test:app and screenshots (494317f)
- feat: show a save's emulator, slot and size as icon chips (d516ef7)
- feat: name the slot on every save row and in the push dialog (e44762c)
- refactor: ask the slot pairing rule in one place (6fe38ca)
- docs: bring back the TODO with the two save-slot questions (491a05f)
- docs: record the decision against /api/sync/negotiate (1726663)
- feat: settle a save comparison with its hash instead of its clock (4fef5fa)
- feat: turn away an unsupported RomM server (17fb581)
- feat: pair saves with RomM on the slot rather than the file name (f7e962f)
- chore: silence Node's transform-types and typeless-package warnings (6eb1850)
- feat: let test:app find its own Electron and window (79ce1d4)
- feat: rename the log to app.log (76763fd)
- feat: log every launch to logs/launcher.log (5e10d06)
- test: increase screens test:app coverage (6a53081)
- refactor: extract fetchToFile for the three public downloads (6660eae)
- fix: keep a paged grid from stalling when its query changes mid-flight (b5cabd8)
- refactor: add folderOf beside fileNameOf (b555c02)
- refactor: extract a usePagedRoms hook (ce80b39)
- refactor: extract a shared TransferProgress component (4ebb103)
- refactor: extract StatusPill and StatusBadge components (9209d34)
- refactor: reuse UninstallDialog on the downloads screen (87c568b)
- feat: show the update download as a progress bar (c47c0c7)

## 0.13.0 — 2026-09-07

- test(app): wait for RomM before reading the favourites shelf (908ce91)
- chore: update electron, lucide-react and the dev tooling (f8ea62f)
- fix: decide the display backend inside the image (e89e6d8)
- fix: register RomMix as a device so a token can push saves (68827a4)
- fix: match a save to its game by name rather than by prefix (574e9e9)
- fix: start in a gamescope session that has no Wayland socket (a02fcc2)
- refactor: rework the colours of the saves rows (52497be)
- feat: mark incompatible saves in the saves list (dc14a2d)
- fix: say when RomM refused a save instead of reporting nothing to send (5c59f4e)
- feat: log how many saves RomM offered when a pull takes none (fb9de92)
- fix: pull the saves that were listed but never fetched (52a6e9e)
- feat: tag a libretro save with the core that wrote it (d6903a3)
- feat: add log entries for every file RomMix copies, moves or deletes (2586c36)

## 0.12.0 — 2026-09-04

- feat: show the version RomMix is running in the footer (29df809)
- test(unit): cover a Switch save folder being copied aside by a pull (965beef)
- feat: keep the last three copies of a save a pull overwrites (5b78266)

## 0.11.0 — 2026-09-04

- test(app): stop the walk to a button looping between two controls (6f02be6)
- fix: stop a resting pointer taking the highlight when the page moves (95a4b5f)
- fix: hide the buttons that cannot stop a download any more (eef8b81)
- fix: say what a download is doing after the last byte (c87bf06)
- feat: draw a progress bar while an emulator build downloads (6838dbe)
- feat: create the ROM folder when Eden or shadPS4 is installed (9bb947f)
- feat: show progress while BIOS files download (6ceda45)
- fix: stop SteamOS doubling every character typed into a field (2fbdc1c)
- fix: stop the menu running over the brand and the server line (be02b9d)
- fix: keep focus out of the page behind a modal that has no buttons (c23ad0e)
- fix: update the platform counts when a filter changes (259acea)
- docs: update the feature list (8499c21)
- refactor(i18n): draw the language flags instead of typing them (e651b2f)
- feat(site): download the newest AppImage from the home page (2778d8b)
- test(app): uninstall a game from the list it is in (039f7b1)
- test(app): refuse a push, then tell it to stop asking (2dd21ff)
- test(app): bring a state down as well as a save (e79eaf6)
- test(app): clear the transfers that have finished (142c302)

## 0.10.0 — 2026-09-04

- test(app): read the interface in another language (2ace921)
- test(app): hand a platform to another emulator (a882dbe)
- test(app): install one BIOS file, and look at the disk again (0439108)
- test(app): answer the question that moves the library (8e9ae25)
- test(app): sign in the other two ways, and from a fresh install (2da4beb)
- test(app): tell two icon buttons apart while walking to one (a1a9d9b)
- test(app): choose which runner plays a system (5ae631e)
- test(app): move saves by hand, and a state with them (06a1c04)
- test(app): drive a transfer from the row it is drawn on (8e47d25)
- test(app): sign out again at the end of pairing (150749c)
- test(app): press the heart on a game (c462872)
- test(app): press the two buttons on the downloads screen (0bac618)
- test(app): wait for a deleted save to go before reading the disk (e733c4c)
- test(app): look at the screenshots of a game (161bbc1)
- test(app): say how far through a game you are (671ff57)
- test(app): put a game on a shelf and take it off again (ffe2db7)
- test(app): delete a save from the server as well as this disk (18f86a8)
- docs: drop the TODO, which only described unsupported servers (3d86e47)
- feat: put an icon beside every page and dialog title (06a6630)
- test(app): cover going offline and coming back (0dbf75a)
- test(app): serve cover art from the fake RomM (19c79b6)
- chore: name release commits with the new convention (12ac6fe)
- test(app): cover the pad while an emulator owns the screen (b7be3e0)
- docs: adopt type(scope) prefixes on commit subjects (013ca0c)
- test(app): close an emulator refusing to quit (51f2c55)
- test(app): cover grouping the downloads screen by system (7a6e4c4)
- test(app): cover deleting a save from one end only (9e4f62b)
- test(app): cover signing in by pairing (bd6997a)
- test(app): type into the library's search box (27b3273)
- test(app): cover the library's scope and platform filters (8a0abca)
- refactor(test): split the app scenarios by whether their order matters (600e7b8)
- test(app): drive it with a mapped and an unmapped controller (c4f7ba1)
- test(schema): check the bodies RomMix sends against RomM's own schema (3f9e589)
- test(app): cover the shelves RomM derives (e068c29)
- test(app): cover the pointer and the page scrolling under it (17d5074)
- test(app): reach the tab strips and the two buttons that are not directions (b90529f)
- ci: run the app suite before a release (ec5a543)
- test(unit): pin the arithmetic behind every directional press (821d5ee)
- test(app): cover the collections, settings and emulators screens (7319741)
- test(app): leave a screenshot behind wherever an app test gives up (a13667f)
- test(app): cover a download paused and picked up again (8764b25)
- test(app): cover uninstalling a game and its folder (a4b71ba)
- test(app): ask the emulator what it found rather than the screen (1734184)
- fix: keep walking the library when RomM sends no count (09d2177)
- test(app): cover a BIOS reaching the folder an emulator reads it from (4a7f63d)
- ci: give Electron a usable sandbox helper (f57edac)
- feat: record what a disc set is made of when it arrives file by file (2981ac7)
- test(app): cover a save going down before a session and back up after (67c68ad)
- test(app): drive a launch and the server going away (425d729)
- test(schema): check the types against RomM 5.0.0 as well (8f46558)
- ci: fetch Electron before the app tests (438ed04)
- test(app): drive the built app against a fake RomM (411e2f8)
- test(schema): check the types against RomM's own schema (2d34b59)
- refactor: split the biggest files along the seams they already had (fa08f04)
- test(unit): cover the decisions the offline work makes (ad1d0f7)
- feat: say in the log when the server comes and goes (8172211)
- feat: pick the download queue up again when RomM comes back (f9996f1)
- feat: send saves left unsent when RomM comes back (f26263e)
- feat: add an offline mode (a106119)

## 0.9.0 — 2026-09-01

- Fold a version's release candidates into its finished section (6189dd7)
- Insert a finished version above its candidates, not over them (9e19fe4)
- Warn on a delete only when there is no other copy to come back from (26413f7)
- Show a push and the Saves tab the same way (4f23f59)
- Ask which end to delete a save from in the dialog, not the row (38df6d4)
- Let the date format be chosen, and default to day first (0a8f6c8)
- Name the device a save came from (5b5980c)
- Say where a save came from only where it changes what to do (937dbd8)
- Order the Saves tab by the instant each save changed (0555fb6)
- Give every dialog the width the rule already promised (fcd24aa)
- Leave saves RomM already has out of the push confirmation (21e3738)
- Tighten what RomMix will write, open and navigate to (4605e0f)
- Add the commit id to the changelog subjects (8550a3d)
- Report play time in a shape RomM will accept (baa1f70)
- Mark a running game as now playing on RomM (f83959a)
- Offer release candidates to whoever asks for them (3e1e57e)
- Close the emulator through its process group, not its pid (61ddfca)
- Cover the ways an emulator is closed and a game is removed (2968961)
- Make forcing an emulator closed do something, and say that it did (63da0d3)
- Record what a game is made of instead of storing it twice (065c685)
- Lift the footer's fade above the hints instead of across them (3bb65d0)
- Stop naming one file of a game the uninstall will delete (743b1fe)
- Say what the download button actually did (d45359a)
- Check an archived game against RomM's hash after unpacking it (efb26be)
- Fix the download queue's order, and split it into three sections (c9dea57)
- Add the year icon to the home banner's chip (1c03fd8)
- Read RomM's release date as milliseconds (1bb2b6e)
- Let the waiting transfer overtake the one on the wire (5b1514e)
- Update to Electron 44 and refresh the dependencies (f7aaeba)
- Test the empty-HOME fallback without the machine's XDG variables (71fbb9f)
- Leave the working install alone when a new one is refused (8d9d335)
- Cover the installs a plain name does not describe (e0401dc)
- Drop unused translations (479d2c8)
- Say what preferring on-screen candidates actually does (bf545a8)
- Keep the RomM client's own types to itself (e058c1b)
- Name the two directory walks for what they return (f4e3135)
- Say why a download stopped when there is a reason to give (8edf0c8)
- Keep a name the server chose inside the folder it is for (9c114b7)
- Read a state file that is not what RomMix wrote as an empty one (42bab4a)
- Ask the example descriptor and the language state the same questions (423168c)
- Ask for Node 24 (0b06f8e)
- Rebuild a shelf's query once per query, not once per page (fee40fd)
- Split the game screen's logic out of its markup (858e858)
- Separate the transfer queue from the library it writes into (c6a3ec7)
- Read the desktop's directories from one place (fee18fb)
- Test the folder-shaped save against a folder-shaped save (8f254e4)
- Keep the installed emulator until its replacement has arrived (59763ba)
- Check what RomMix installs against the digest it was published with (4cc97f9)
- Raise the coverage floors to what the suite now reaches (746fde0)
- Cover the zip writer's trees, links and refusals (01a2a95)
- Ask every EmuDeck launcher and every RetroDECK component (d7584f2)
- Cover save sync's failure paths and what a push preview claims (4d785d6)
- Cover the RomM client's probes, listings and asset endpoints (4bd1b68)
- Test the half of host.ts that runs another program (0aea3ae)
- Test the emulator probe against a described machine (0b80714)
- Correct what EmuDeck's descriptor says about an unknown launcher (55fcb4e)
- Say what really happens when RomM refuses a status (4047363)
- Name a listing's key for what it is (ef8d1ed)
- Remove the blank lines a deleted phrase left in the catalogues (59cb909)
- Stop the installed event carrying an argument nothing reads (9c45fc3)
- Put seven doc comments back on what they describe (67c5115)
- Describe what verifying does to each of the two files it takes (81a1f9a)
- Check a BIOS only where RomM has a hash to check it against (eba1969)
- Say when a download was refused for its hash (9501694)
- Put a promoted download in front of everything that is waiting (5b97146)
- Drop folder readings once they have gone stale (1b5e0c3)
- Clear a stopped transfer's intent even when it finished anyway (017e657)
- Let an update's commit message carry a body (9dd09c1)
- Draw real console icons in the demo (5a475df)
- Stop telling the player how save syncing works (0461f35)
- Add a full-screen launch screen (e2f5c88)
- Let a waiting download start now (c229340)
- Say how far through a game you are (e33c3b0)
- Forget the folder readings when a transfer is thrown away (96a5744)
- Add a TODO list (2e68131)
- Check what arrived against the hash RomM holds (de04257)
- Read a system folder once per page rather than once per game (a62f8e6)
- Keep download progress off the screens that do not show it (ea2d3b7)
- Measure only what is on the screen when focus moves (8da50ef)
- Write and announce adopted games as a batch (f4bc3a0)

## 0.8.1 — 2026-08-29

- Give the tabs and the page's links their icons (1762288)
- Show screenshots and badges in the README (84814bb)
- Stop the pairing countdown restarting when the screen redraws (58a353c)
- Say when an action is not available in the demo (e334b04)
- Centre the landing page's arrows and stop them scrolling the page (75c437e)

## 0.8.0 — 2026-08-28

- Stop the log rotation tests from flooding the console (fb31de7)
- Save the landing page's screenshots as WebP instead of PNG (3aa67af)
- Show real screenshots on the landing page (aa3eeeb)
- Log rotation and retention (84435ff)
- Put the changelog on the release page (0dc57fc)
- Let downloads be paused and resumed (5ab92e9)
- Fix clicks on buttons inside a focusable row (9007b2a)
- Pick a broken ROM download up where it stopped (59e97f1)

## 0.7.8 — 2026-08-28

- Run the checks before every commit (4149fca)
- Name the next queued update after each commit (425a7e3)
- Shorten the release page's instructions (45a70f6)
- Cover the main process with unit tests (3849ff8)
- Expand/collapse game description (a1d0817)
- Add navigation sounds (5b28cfa)
- Add a downloaded-only filter to the library (29e613a)
- Make remote tag more readable in game files tab (2f7c2ca)
- Add screenshot viewer in game details page (9d74349)
- Show the size of local game files (57b3071)

## 0.7.7 — 2026-08-27

- Stop back walking through every screen you have visited (03e17c5)
- Make force close reach the emulator, not just its wrapper (0c29983)

## 0.7.6 — 2026-08-27

- Give the home page's featured game a backdrop (39de651)
- Land on the tile below when moving between shelves (ad77507)
- Stop the push dialog warning about a save RomM already matches (1700556)
- Stop a save reading as newer on RomM right after you push it (edae0b9)

## 0.7.5 — 2026-08-26

- Add screenshots (25ebf34)
- Update webpage and readme (ccecf47)
- Write down the project's comment conventions for Claude (a5560da)
- Check for new versions sooner after starting (bd0ab50)

## 0.7.4 — 2026-08-25

- Compare save tags against the emulator id, not the frontend id (24ed392)

## 0.7.3 — 2026-08-25

- Fix EmuDeck detection, its Run button, and re-pairing on every start (466fcc7)
- Offer only the EmuDeck launchers that are actually installed (8dc23df)

## 0.7.2 — 2026-08-25

- Add a language dropdown with flags and a GitHub star count to the site header (76fde39)
- Fix the demo crashing on load (1822555)

## 0.7.1 — 2026-08-25

- Put the save push buttons on one row (6fe1ee1)
- Show a game's files as one list tagged by where each one is (3d87771)

## 0.7.0 — 2026-08-25

- Offer to force an emulator closed when it ignores the request to quit (3304642)
- Add flags to the language setting and an icon to the launch variant buttons (2487b16)
- Show the favourites button as an icon only (a47d343)
- Report BIOS and save-preview failures instead of showing an empty result (4a0ab3f)
- Add a Collections page and assign games to collections from the game details page (5902483)
- Add controller setup to Eden's notes (aa52897)
- Show an emulator's setup steps as soon as it is installed (48b191b)
- Show the running overlay for an emulator started on its own (1413082)
- Tell Eden users to turn off its exit confirmation (e2fd53b)
- Move emulators out of Settings onto a page of their own (3c98c52)
- Explain what moving the ROM library costs before it moves (0e792f9)
- Default new installations to the shared RomMix ROM folder (9379597)
- Internationalization (55708ec)

## 0.6.0 — 2026-08-24

- Auto update, split settings page into tabs (482b5d9)

## 0.5.1 — 2026-08-24

- Update webpage and readme (ae26b50)
- Add "do not ask again" button in save confirmation dialog, refactor code and split big files (fc09f34)
- Details tab columns cap (0720599)
- Split delete save buttons, fix saves shown as "newer here" (315113a)

## 0.5.0 — 2026-08-23

- Code audit, improve tests and documentation (aa3fc59)

## 0.4.2 — 2026-08-23

- Add collection write scope to romm, fix rom file to run, allow exit from shortcuts (6b0d797)

## 0.4.1 — 2026-08-23

- Add steam launcher script (eef2246)
- Update troubleshooting area of readme (f1727d7)

## 0.4.0 — 2026-08-23

- Fix appimage creation in workflow (2301edd)
- Migrate from flatpak to appimage, add changelog (163b999)
- Improve website, remove host env vars, add preview:web and preview:app (7c383c0)

## 0.3.0 — 2026-08-23

- Fix host env leak, improve navigation, add setup wizard, rom storage choice, support link (6830c03)
- Improve website, fix retrodeck launcher (cc83116)

## 0.2.0 — 2026-08-22

- Use romm demo library (a0280f6)
- Logs all events into a file (9ac1ad8)
- Update workflows (d391969)
- Add website and demo, fix size on 4k screen, start eden in fullscreen, fix gamepad (4b33bc0)
- Improve layout and menu, add web preview (52d4f60)
- Improve about tab in game details, add favourite button, fix start/close emulator (3fec8bd)
- Refactor libretro, improve launcher, close emulator fix, improve saved files list (1e63993)
- Add license (0434f9d)

## 0.1.0 — 2026-08-20

First release.
