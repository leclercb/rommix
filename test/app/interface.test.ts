import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { DATE_FORMATS, dateFormatters } from '@shared/i18n/dates.ts'
import { en } from '@shared/i18n/en.ts'
import { fr } from '@shared/i18n/fr.ts'
import { manualPath } from '@shared/rommassets.ts'
import { atHome, POLL_MS, SETTLE_TIMEOUT_MS, type App } from './driver.ts'
import { startScenario, type Scenario } from './harness.ts'
import type { FakeRomm } from './server.ts'

/**
 * The screens, and the three ways of driving them.
 *
 * Nothing here downloads a game or starts one, so nothing here depends on what
 * ran before it: each scenario navigates to the section it is about and reads
 * what is drawn. That is the difference from `games.test.ts`, which is one
 * session in order and has to be.
 *
 * What it is all for is the seam nothing else can see: these screens are drawn
 * by the renderer, filled over IPC and read through the preload bridge, and a
 * channel renamed in `src/main/ipc/` and not in `src/preload/` typechecks,
 * lints, passes every unit test and builds perfectly.
 *
 * The screens are found by the handles they carry on purpose, never by their
 * text, which changes with the language, nor by position, which changes
 * whenever a button is added. CONTRIBUTING lists the handles; add one when a
 * test needs it rather than reaching for a label.
 */

let scenario: Scenario
let server: FakeRomm
let app: App
let emulator: Scenario['emulator']

before(async () => {
  scenario = await startScenario()
  ;({ server, app, emulator } = scenario)
})

after(async () => {
  await scenario?.stop()
})

describe('the collections screen', () => {
  test('the shelves it draws are the ones the server holds', async () => {
    await app.goTo('collections')
    await app.waitFor(
      `document.querySelector('[data-screen="collections"]')`,
      'the collections screen'
    )

    // Filled from its own request, so being on the screen is not yet having
    // been answered — the same wait the home screen's shelves need.
    await app.waitFor(`document.querySelector('.card__title')`, 'the shelves to fill')
    const drawn = await app.read<string[]>(
      `[...document.querySelectorAll('.card__title')].map((one) => one.textContent)`
    )
    assert.deepEqual(
      drawn,
      server.collections.map((one) => one.name),
      `the screen drew ${JSON.stringify(drawn)}`
    )
  })

  test('opening one asks for the games on it, and no others', async () => {
    await app.choose('.card')
    await app.waitFor(`document.querySelector('[data-rom="1"]')`, 'the games on the shelf')

    // The filter is the point. A shelf that listed the whole library would look
    // right on a fake this size and be wrong on a real one.
    const asked = server.asked.filter((one) => one.path.includes('collection_id=10'))
    assert.ok(asked.length > 0, 'it should have asked for the collection by id')
    assert.equal(
      await app.read<boolean>(`Boolean(document.querySelector('[data-rom="3"]'))`),
      false,
      'a game that is not on the shelf should not be drawn on it'
    )
  })

  test('the ones RomM derives are behind a lid, and cost nothing while it is shut', async () => {
    await app.goTo('collections')
    await app.waitFor(`document.querySelector('.group__header')`, 'the shelves to fill')

    // Two groups: the ones somebody made, open, and the ones RomM worked out,
    // closed. `data-open` rather than which comes second — the order is a
    // layout decision and this is about the lid.
    await app.waitFor(
      `document.querySelectorAll('.group__header[data-open="false"]').length === 1`,
      'the derived shelves to be closed'
    )

    // Not merely hidden. RomM derives one per genre, per franchise, per
    // company, which on a real library is dozens — a lid that still drew them
    // all would be a lid in name only.
    const drawn = await app.read<string[]>(
      `[...document.querySelectorAll('.card__title')].map((one) => one.textContent)`
    )
    assert.equal(
      drawn.some((name) => name === server.virtualCollections[0].name),
      false,
      `a closed group should have drawn no tiles, but the page has ${JSON.stringify(drawn)}`
    )
  })

  test('opening it draws them, and leaves the empty one out', async () => {
    await app.choose('.group__header[data-open="false"]')
    await app.waitFor(
      `[...document.querySelectorAll('.card__title')].some((one) => one.textContent === ${JSON.stringify(server.virtualCollections[0].name)})`,
      'the derived shelves to be drawn'
    )

    // A shelf with nothing on it is one RomM keeps and this screen drops:
    // opening it would be a page saying it is empty.
    const drawn = await app.read<string[]>(
      `[...document.querySelectorAll('.card__title')].map((one) => one.textContent)`
    )
    const bare = server.virtualCollections.find((one) => one.rom_count === 0)
    assert.equal(
      drawn.includes(bare?.name ?? ''),
      false,
      `${JSON.stringify(bare?.name)} holds nothing and should not be offered`
    )
  })

  test('and a derived one is asked for by the name only it goes under', async () => {
    const derived = server.virtualCollections[0]
    await app.choose(`[data-collection="${derived.id}"]`)
    await app.waitFor(`document.querySelector('[data-rom]')`, 'the games on the derived shelf')

    // The id is a string and the parameter is not the one a collection somebody
    // made uses. Sending `collection_id` here would answer with somebody's
    // shelf number 0 or with nothing, and either reads as an empty genre rather
    // than as a request built wrong.
    const asked = server.asked.filter((one) =>
      one.path.includes(`virtual_collection_id=${encodeURIComponent(derived.id)}`)
    )
    assert.ok(asked.length > 0, `it should have asked for ${derived.id} as a virtual collection`)
  })
})

describe('the settings screen', () => {
  test('what the server said about itself is what it shows', async () => {
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-screen="settings"]')`, 'the settings screen')

    // The whole round trip for the heartbeat, which nothing else checks: the
    // version RomM reports is stored by `connection.ts`, carried over IPC and
    // drawn here. Everywhere else it is only ever logged.
    const shown = await app.read<string[]>(
      `[...document.querySelectorAll('.kv dd')].map((one) => one.textContent)`
    )
    assert.ok(
      shown.some((one) => one?.includes(server.baseUrl)),
      `the address was not among ${JSON.stringify(shown)}`
    )
    assert.ok(
      shown.some((one) => one === server.version),
      `the server version was not among ${JSON.stringify(shown)}`
    )
  })

  test('and its other two tabs are reachable from the shoulder buttons', async () => {
    // Everything RomMix can be told to do that is not about one game lives
    // behind this strip — where the library goes, which emulator runs what.
    // Until now nothing had opened either of them.
    await app.press('TabNext')
    await app.waitFor(
      `document.querySelector('[data-tab="games"]')?.dataset.active === 'true'`,
      'the games tab'
    )

    await app.press('TabNext')
    await app.waitFor(
      `document.querySelector('[data-tab="system"]')?.dataset.active === 'true'`,
      'the system tab'
    )

    // The panel under the strip is what actually changed; a tab that marked
    // itself active over the previous tab's contents would pass a check on the
    // strip alone.
    await app.waitFor(
      `document.querySelectorAll('.panel__body *').length > 0`,
      'the system tab to have drawn something'
    )
  })

  test('a press off a row still sliding into view stays in that row', async () => {
    // Down onto a row below the edge of the window starts the page sliding,
    // and the rest of that row is still below the edge when a quick second
    // press arrives. Judged against what was on screen, Right off the first
    // option went up to the row the page was leaving.
    await app.goTo('home')
    await app.goTo('settings')
    await app.waitFor(
      `document.querySelector('[data-option="iso"]')?.matches('[data-focused]') ?? false`,
      'the date formats'
    )
    const onDates = `${JSON.stringify(DATE_FORMATS)}.includes(document.querySelector('[data-focused="true"]')?.dataset.option)`
    for (let step = 0; step < 12 && !(await app.read<boolean>(onDates)); step += 1) {
      await app.press('Down')
    }
    const next = await app.read<string | null>(
      `document.querySelector('[data-focused="true"]')?.nextElementSibling?.dataset.option ?? null`
    )
    assert.ok(next, 'the highlight should be on a date format with another after it')

    // Where a quick press finds things: the highlight on the row, and the page
    // not yet caught up with it. Scrolled back by hand rather than raced, so the
    // test does not depend on how fast the machine running it is.
    await app.read(
      `(() => {
         let scroller = document.querySelector('[data-focused="true"]').parentElement
         while (scroller && scroller.scrollTop === 0) scroller = scroller.parentElement
         scroller?.scrollTo({ top: 0, behavior: 'instant' })
         // Until the focus engine has been told, which an observer of the
         // same element is in the same delivery as.
         return new Promise((settle) => {
           const watch = new IntersectionObserver(([record]) => {
             if (record.isIntersecting) return
             watch.disconnect()
             settle(true)
           })
           watch.observe(document.querySelector('[data-focused="true"]'))
         })
       })()`
    )
    assert.ok(
      await app.read<boolean>(
        `document.querySelector('[data-focused="true"]').getBoundingClientRect().top >= window.innerHeight`
      ),
      'the highlight should be below the edge of the window'
    )

    await app.press('Right')
    await app.waitFor(
      `document.querySelector('[data-option=${JSON.stringify(next)}]')?.matches('[data-focused="true"]') ?? false`,
      'the highlight to move along the date formats'
    )
  })
})

describe('the emulators screen', () => {
  test('the emulator the settings point at is the one it calls installed', async () => {
    await app.goTo('emulators')
    await app.waitFor(`document.querySelector('[data-screen="emulators"]')`, 'the emulators screen')

    // Probed on the machine rather than listed from a table, so this is the one
    // place the renderer draws a conclusion about the disk. Eden is the one the
    // harness pointed at a stand-in — see `startScenario`.
    //
    // Waited for rather than read once, and the wait is the test: the row is
    // drawn before the probe has answered, and until it does the badge says
    // "not checked" — which is the same `off` the screen uses for an emulator
    // that is genuinely absent. A read taken on arrival passes for whichever of
    // the two happens to be true.
    await app.waitFor(
      `document.querySelector('[data-emulator="eden"] .status')?.dataset.state === 'ok'`,
      'Eden to be probed and found'
    )

    // And the path it names is the one that was configured, not a guess at
    // where Eden usually lives: a screen that reported the default while the
    // launch used the override would agree with nothing. Behind the row's own
    // lid, every emulator starting shut.
    await app.choose('[data-emulator="eden"] .group__header')
    await app.waitFor(
      `document.querySelector('[data-emulator="eden"] .emulator__line-text')`,
      'the paths Eden was found at'
    )
    const paths = await app.read<string[]>(
      `[...document.querySelectorAll('[data-emulator="eden"] .emulator__line-text')].map((one) => one.textContent)`
    )
    assert.ok(
      paths.some((one) => one?.includes(emulator.path)),
      `the configured path was not among ${JSON.stringify(paths)}`
    )
  })

  test('every emulator RomMix knows about is listed, installed or not', async () => {
    // The list comes off the registry, and `src/config/emulators` is where an
    // emulator is added. One that compiles, registers and then does not reach
    // the screen is a whole feature missing with nothing red to say so.
    const listed = await app.read<number>(`document.querySelectorAll('[data-emulator]').length`)
    assert.ok(listed > 1, `only ${listed} emulators reached the screen`)
  })
})

describe('the buttons that are not on the D-pad', () => {
  test('Start opens the menu from wherever you are', async () => {
    // Bound in App.tsx and advertised in the hint bar as M. Nothing else can
    // reach it: it is not a button on any screen, so a test that only presses
    // directions cannot tell a working binding from a missing one.
    await app.goTo('home')
    await app.press('Menu')
    await app.waitFor(`document.querySelector('[data-screen="settings"]')`, 'the settings screen')
  })

  test('and Y goes to the one search box there is', async () => {
    // The library is where the box lives, so from the home screen the button
    // has to travel before it can search — which is the behaviour, not a
    // shortcut around it.
    await app.goTo('home')
    await app.press('Search')
    await app.waitFor(`document.querySelector('[data-screen="library"]')`, 'the library screen')

    // And on the library itself it lands in the box, which is the only place in
    // RomMix where a key press is meant to become a letter.
    await app.press('Search')
    await app.waitFor(
      `document.activeElement?.tagName === 'INPUT'`,
      'the search box to take the caret'
    )

    /**
     * The highlight and the caret are one thing, or the keyboard dies.
     *
     * Two halves that used to be able to disagree. The shortcut reached past
     * the focus registry and called `.focus()` on the box, so the ring stayed
     * on whatever was focused before — and moving off the box left the caret
     * behind it, which makes `keyboard.ts` stand down for the rest of the
     * screen with nothing on screen to say why.
     */
    await app.waitFor(
      `document.activeElement?.dataset.focused === 'true'`,
      'the ring to be on the box that has the caret'
    )

    /**
     * And the highlight moving off takes the caret with it.
     *
     * With the pointer, because that is one of the two inputs that can do it:
     * while a field holds the caret the keyboard handler stands down by design,
     * so a key cannot reach the rest of the screen — but a mouse move and a pad
     * direction both go straight to the focus engine, and either of them used
     * to leave the caret behind, at which point every key was discarded and a
     * real keyboard was dead for the rest of the screen.
     */
    await app.hover('[data-rom="1"]')
    await app.waitFor(
      `document.activeElement?.tagName !== 'INPUT'`,
      'the caret to be released by the highlight moving off'
    )

    // Back into it, and out the way the hint under the box promises.
    await app.press('Search')
    await app.waitFor(
      `document.activeElement?.tagName === 'INPUT'`,
      'the search box to take the caret again'
    )
    await app.press('Escape')
    await app.waitFor(
      `document.activeElement?.tagName !== 'INPUT'`,
      'the search box to give the caret back'
    )
  })
})

/**
 * The game screen is opened by the download and launch scenarios in
 * `games.test.ts`. What none of them touch is the strip across its panel, and
 * three of its four tabs are the only place saves, files and screenshots are
 * ever drawn.
 */
describe('the tabs on a game', () => {
  test('it opens on details, and the shoulder buttons walk the strip', async () => {
    await app.goTo('library')
    // Any game will do, and that is the point of it being here rather than in
    // `games.test.ts`: the strip and its four panels are drawn from what the
    // server sent about the game, so none of this needs one on the disk.
    await app.choose('[data-rom="3"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    // The strip is bound to LB/RB as well as being focusable, because reaching
    // it by walking focus up from the content is not how a console UI changes
    // tab. That binding is what is under test here.
    await app.waitFor(
      `document.querySelector('[data-tab="details"]')?.dataset.active === 'true'`,
      'the details tab to be the one open'
    )

    await app.press('TabNext')
    await app.waitFor(
      `document.querySelector('[data-tab="saves"]')?.dataset.active === 'true'`,
      'the saves tab'
    )

    await app.press('TabNext')
    await app.waitFor(
      `document.querySelector('[data-tab="files"]')?.dataset.active === 'true'`,
      'the files tab'
    )

    // Back the way it came, which is the half a single direction cannot show.
    await app.press('TabBack')
    await app.waitFor(
      `document.querySelector('[data-tab="saves"]')?.dataset.active === 'true'`,
      'the saves tab again'
    )
  })

  test('the files tab lists the file the server named', async () => {
    await app.press('TabNext')
    await app.waitFor(
      `document.querySelector('[data-tab="files"]')?.dataset.active === 'true'`,
      'the files tab'
    )

    // What a game is called on disk comes off `fs_name`, and it is what the
    // emulator is handed. A tab that showed the game's title instead would look
    // perfectly reasonable and name a file nothing can open.
    const listed = await app.read<string[]>(
      `[...document.querySelectorAll('.asset__name')].map((one) => one.textContent)`
    )
    const rom = server.roms.find((one) => one.id === 3)
    assert.ok(
      listed.some((name) => name === rom?.fs_name),
      `${JSON.stringify(listed)} should have held ${rom?.fs_name}`
    )
  })

  test('and the strip comes round rather than stopping at the end', async () => {
    // Four tabs, four presses. A strip that stopped at the last one would leave
    // the first three unreachable without changing direction, which on a pad is
    // the difference between a control and a puzzle.
    for (let step = 0; step < 4; step += 1) await app.press('TabNext')
    await app.waitFor(
      `document.querySelector('[data-tab="files"]')?.dataset.active === 'true'`,
      'the files tab, one lap later'
    )
  })
})

describe('driving it with a mouse instead', () => {
  test('the pointer moves the highlight without choosing anything', async () => {
    // `useFocusable` binds `onMouseMove` as well as `onClick`, so a pointer
    // and a pad have to agree about what is current. They are two ways into
    // every button in the application and only one of them was ever driven.
    await app.goTo('library')
    await app.waitFor(`document.querySelector('[data-rom="2"]')`, 'the library grid')

    await app.hover('[data-rom="2"]')
    await app.waitFor(
      `document.querySelector('[data-rom="2"]')?.dataset.focused === 'true'`,
      'the highlight to follow the pointer'
    )

    // Hovering is not choosing. A card that opened on the way past would make
    // the interface impossible to cross with a mouse.
    assert.equal(
      await app.read<boolean>(`Boolean(document.querySelector('[data-screen="library"]'))`),
      true
    )
  })

  test('and a click opens what it is on', async () => {
    await app.click('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    // The same game the pointer was over, rather than whatever the highlight
    // happened to be on when the press arrived.
    const title = await app.read<string>(`document.querySelector('.game-hero__title')?.textContent`)
    assert.equal(
      title,
      server.roms.find((one) => one.id === 2)?.name,
      `the screen that opened says ${JSON.stringify(title)}`
    )
  })
})

describe('a page taller than the screen', () => {
  test('walking down brings what is below the fold into view', async () => {
    // The failure this is about is one the stylesheet made real once already:
    // on a screen too short for them, the games are drawn below the fold, where
    // they are focusable and invisible — which reads as a focus engine that has
    // stopped working rather than as a page that has not scrolled. Every focus
    // move is supposed to scroll the page under it. See `revealElement`.
    await app.goTo('emulators')
    await app.waitFor(`document.querySelector('[data-emulator]')`, 'the emulator list')

    const scroller = `document.querySelector('.content')`
    await app.waitFor(
      `${scroller}.scrollHeight > ${scroller}.clientHeight`,
      'a page worth scrolling'
    )
    assert.equal(await app.read<number>(`${scroller}.scrollTop`), 0)

    // Far enough down to leave the first screenful behind, one press at a time
    // the way a player would.
    for (let step = 0; step < 12; step += 1) await app.press('Down')

    // Waited for rather than read: unless the desktop asks for reduced motion
    // the page slides rather than jumps, so the press is over several frames
    // before the scroll it caused is.
    await app.waitFor(`${scroller}.scrollTop > 0`, 'the page to follow the highlight')

    // And what it landed on is on the screen, which is the whole point: a
    // scroll that moved the page without catching up with the highlight is the
    // same bug wearing a different number.
    await app.waitFor(
      `(() => {
         const box = document.querySelector('[data-focused="true"]')?.getBoundingClientRect()
         return Boolean(box && box.top >= 0 && box.bottom <= window.innerHeight)
       })()`,
      'the highlighted element to be within the window'
    )
  })

  test('and the last press goes to the end of the page rather than nowhere', async () => {
    // Past the last focusable there is still page — a title, the paragraph
    // saying what the screen is for, the note under the last row. `scrollToEnd`
    // is what stops the press that means "further down" from being inert while
    // there is plainly more to read.
    const scroller = `document.querySelector('.content')`
    for (let step = 0; step < 40; step += 1) await app.press('Down')

    const atEnd = await app.read<boolean>(
      `${scroller}.scrollTop + ${scroller}.clientHeight >= ${scroller}.scrollHeight - 2`
    )
    assert.equal(atEnd, true, 'holding Down should have reached the bottom of the page')
  })

  test('the wheel scrolls it too, and the next press brings focus back', async () => {
    const scroller = `document.querySelector('.content')`
    const wasAt = await app.read<number>(`${scroller}.scrollTop`)
    // Backwards, because the scenario above left the page at its bottom. A turn
    // of the wheel is a distance rather than a destination, so this asks how far
    // it went rather than where it arrived.
    await app.wheel('.content', -900)
    await app.waitFor(`${scroller}.scrollTop < ${wasAt}`, 'the wheel to move the page')

    // The highlight did not move, so it is now somewhere off the screen. The
    // next press has to bring the page back to it rather than carrying on from
    // wherever the wheel left the view.
    await app.press('Down')
    await app.waitFor(
      `(() => {
         const box = document.querySelector('[data-focused="true"]')?.getBoundingClientRect()
         return Boolean(box && box.top >= 0 && box.bottom <= window.innerHeight)
       })()`,
      'the page to come back to the highlight'
    )
  })
})

/**
 * The controller, which is the input RomMix is actually built for and the one
 * nothing else here can produce.
 *
 * Chromium polls `navigator.getGamepads()` rather than delivering events, so a
 * pad is an object the page reads sixty times a second — see `plugInPad`.
 *
 * Button numbers are written out rather than imported: `input/gamepad.ts` holds
 * the same numbers, and a test that shared the table with the code would agree
 * with it however either of them changed.
 */
describe('driving it with a controller', () => {
  /** Standard mapping: A, the d-pad, and the shoulders. */
  const A = 0
  const DPAD_RIGHT = 15

  test('the d-pad moves the highlight and A opens what it is on', async () => {
    await app.goTo('library')
    await app.waitFor(`document.querySelector('[data-rom="1"]')`, 'the library grid')

    const pad = await app.plugInPad()
    // The pointer puts the highlight somewhere known without choosing it, which
    // no press can do.
    await app.hover('[data-rom="1"]')

    await pad.tap(DPAD_RIGHT)
    await app.waitFor(
      `document.querySelector('[data-rom="2"]')?.dataset.focused === 'true'`,
      'the highlight to step right'
    )

    await pad.tap(A)
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game it was on')
    await pad.unplug()
  })

  test('a held direction repeats, and a tap does not', async () => {
    // The repeat is the pad's alone: a keyboard's comes from the operating
    // system, and the driver sends one event per press. Without it, crossing a
    // library of any size means pressing a hundred times.
    await app.goTo('library')
    const pad = await app.plugInPad()

    await app.hover('[data-rom="1"]')
    await pad.tap(DPAD_RIGHT)
    const afterOne = await app.read<string>(
      `document.querySelector('[data-focused="true"]')?.dataset.rom`
    )
    assert.equal(afterOne, '2', 'one press should be one step')

    await app.hover('[data-rom="1"]')
    await pad.hold(DPAD_RIGHT)
    // Past the delay before repeating starts, and far enough into it for
    // several. See REPEAT_DELAY_MS and REPEAT_INTERVAL_MS.
    await app.waitFor(
      `Number(document.querySelector('[data-focused="true"]')?.dataset.rom) > 2`,
      'a held direction to carry on moving'
    )
    await pad.release(DPAD_RIGHT)
    await pad.unplug()
  })

  test('a pad Chromium could not identify is still a working pad', async () => {
    // The case `UNMAPPED` exists for: an Xbox pad over Bluetooth, a clone, or
    // anything missing from the vendor table Chromium keeps. Its buttons are
    // nearly in the standard places, and the two that are not are the two here —
    // the d-pad arrives as a hat on axes 6 and 7 rather than as buttons, and
    // Start is button 7.
    //
    // Nobody holding one can tell this from a controller RomMix ignores, and
    // no keyboard test can reach it.
    const HAT_X = 6
    const UNMAPPED_START = 7

    await app.goTo('library')
    const pad = await app.plugInPad('')
    await app.hover('[data-rom="1"]')

    await pad.axis(HAT_X, 1)
    await app.waitFor(
      `document.querySelector('[data-rom="2"]')?.dataset.focused === 'true'`,
      'the hat to move the highlight'
    )
    await pad.axis(HAT_X, 0)

    await pad.tap(UNMAPPED_START)
    await app.waitFor(`document.querySelector('[data-screen="settings"]')`, 'the settings screen')
    await pad.unplug()
  })

  test('and the same button on a mapped pad is the right trigger, not Start', async () => {
    // Button 7 is a trigger on a pad Chromium mapped, and reading it as Start
    // would open the menu every time somebody held it — which is most of a
    // racing game.
    await app.goTo('library')
    const pad = await app.plugInPad('standard')
    await pad.tap(7)

    // Still where it was. Asserted rather than waited for, because what is
    // being claimed is that nothing happened.
    assert.equal(
      await app.read<boolean>(`Boolean(document.querySelector('[data-screen="library"]'))`),
      true,
      'the right trigger should not have opened the menu'
    )
    await pad.unplug()
  })

  test('Settings names the pad it can see, which is the pre-flight answer', async () => {
    // A controller that does not work looks the same from the sofa whichever
    // end it failed at. A name here means the pad reached the page and the
    // fault is further in; nothing means it never arrived.
    const pad = await app.plugInPad()
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-tab="system"]')`, 'the settings tabs')
    await app.choose('[data-tab="system"]')

    await app.waitFor(
      `document.body.textContent.includes('RomMix test pad')`,
      'the pad to be named on the system tab'
    )
    await pad.unplug()
  })
})

/**
 * Last on purpose: it takes the server away and does not put it back.
 */

describe('narrowing the library down', () => {
  test('a platform chip asks the server for that platform and nothing else', async () => {
    await app.goTo('library')
    await app.waitFor(`document.querySelector('[data-rom="1"]')`, 'the whole library')

    const megadrive = server.platforms[0]
    await app.choose(`[data-platform="${megadrive.id}"]`)

    // Narrowed at the server rather than in the page. A library runs to
    // thousands and arrives a page at a time, so a filter applied to what has
    // been fetched so far would agree with this fake and be wrong on anything
    // real — it would hide the games it has and never ask for the rest.
    await app.waitFor(`!document.querySelector('[data-rom="2"]')`, 'the other platforms to go')
    assert.ok(
      server.asked.some((one) => one.path.includes(`platform_ids=${megadrive.id}`)),
      'it should have asked for that platform by id'
    )

    // What is left is the platform that was asked for.
    const shown = await app.read<number[]>(
      `[...document.querySelectorAll('[data-rom]')].map((one) => Number(one.dataset.rom))`
    )
    const expected = server.roms
      .filter((one) => one.platform_id === megadrive.id)
      .map((one) => one.id)
    const byNumber = (a: number, b: number): number => a - b
    assert.deepEqual(
      shown.sort(byNumber),
      expected.sort(byNumber),
      'the grid should hold that platform'
    )
  })

  test('and All platforms puts them back', async () => {
    await app.choose('[data-platform="all"]')
    await app.waitFor(`document.querySelector('[data-rom="2"]')`, 'the whole library again')
  })

  test('Downloaded only is answered from this disk, without asking the server', async () => {
    // The one filter that is not a query. The downloaded scope is what the
    // machine holds, which RomMix already knows — asking the server to name
    // them would be a request that cannot be answered, since RomM has no idea
    // what is on this disk.
    const askedSoFar = server.asked.length
    await app.choose('[data-option="downloaded"]')
    await app.waitFor(
      `document.querySelector('[data-option="downloaded"]')?.dataset.active === 'true'`,
      'the downloaded scope to be chosen'
    )

    // Nothing has been downloaded in this file, so the honest answer is none —
    // and the interesting half is that it did not go and ask.
    await app.waitFor(`!document.querySelector('[data-rom]')`, 'the grid to empty')
    assert.deepEqual(
      server.asked.slice(askedSoFar).filter((one) => one.path.startsWith('/api/roms?')),
      [],
      'the downloaded scope should not have asked the server for a library'
    )
  })

  test('and All games goes back to what the server has', async () => {
    await app.choose('[data-option="all"]')
    await app.waitFor(`document.querySelector('[data-rom="2"]')`, 'the server library again')
  })
})

describe('searching the library', () => {
  test('what is typed reaches the server as a search, once', async () => {
    await app.goTo('library')
    await app.waitFor(`document.querySelector('[data-rom="2"]')`, 'the whole library')

    // Y is how anybody gets here, and the caret is what decides where typing
    // lands — see `type` in the driver.
    await app.press('Search')
    await app.waitFor(`document.activeElement?.tagName === 'INPUT'`, 'the caret in the box')

    const askedSoFar = server.asked.length
    // A letter at a time, because the thing being checked is what happens
    // between them: the box waits for a pause before asking, and without that a
    // four-letter word is four queries against a library of thousands.
    for (const letter of 'Tobu') await app.type(letter)

    await app.waitFor(`document.querySelector('[data-rom="2"]')`, 'the game that matches')
    await app.waitFor(`!document.querySelector('[data-rom="1"]')`, 'the ones that do not')

    const sent = server.asked
      .slice(askedSoFar)
      // The grid's own query rather than the counts that go out on the same
      // term: the platform chips are counted one query apiece, and what is
      // being weighed here is how long the box waited before asking at all.
      .filter((one) => one.path.includes('search_term=Tobu') && !one.path.includes('platform_ids'))
    assert.equal(sent.length, 1, `four letters should be one query, not ${sent.length}`)

    // The chips narrow with the grid. A platform's own count is the whole
    // platform, and a chip left carrying it under a search promises games the
    // grid it opens does not hold.
    const gameboy = server.platforms[1]
    await app.waitFor(
      `document.querySelector('[data-platform="${gameboy.id}"]')?.textContent?.includes('(1)')`,
      'the Game Boy chip to count what matches'
    )
    await app.waitFor(
      `!document.querySelector('[data-platform="${server.platforms[0].id}"]')`,
      'the platforms with nothing matching to go'
    )

    // Out of the field before anything else is driven. While it holds the caret
    // the keyboard handler stands down, so a scenario that walked away leaving
    // it there would take the menu with it for everything after.
    await app.press('Escape')
    await app.waitFor(`document.activeElement?.tagName !== 'INPUT'`, 'the caret to come back')
  })

  test('and a game opened from it comes back to the same search', async () => {
    // Opening a game takes the screen down, so what was filtered for travels on
    // the route — see `LibraryView`. Typing the title again for every game in a
    // list of matches is the whole of the bug this pins.
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    await app.press('Escape')
    await app.waitFor(`document.querySelector('[data-screen="library"]')`, 'the library again')

    assert.equal(
      await app.read<string>(`document.querySelector('.field__input')?.value`),
      'Tobu',
      'the box should still hold what was searched for'
    )
    await app.waitFor(`document.querySelector('[data-rom="2"]')`, 'the game that matches')
    await app.waitFor(`!document.querySelector('[data-rom="1"]')`, 'the ones that do not')
  })

  test('and leaving the screen forgets it', async () => {
    // The search is a way of looking at the library rather than a setting, so
    // coming back to it should be the whole library and not the last thing
    // somebody looked for.
    await app.goTo('home')
    await app.goTo('library')
    await app.waitFor(`document.querySelector('[data-rom="1"]')`, 'the whole library again')
    assert.equal(
      await app.read<string>(`document.querySelector('.field__input')?.value`),
      '',
      'the box should have been emptied'
    )
  })
})

describe('coming back from a game', () => {
  test('the library hands the highlight back to the card it was opened from', async () => {
    // A card that is not the first, which is where a grid drawn afresh puts
    // the highlight anyway. See `LibraryView.romId`.
    await app.goTo('library')
    await app.waitFor(`document.querySelector('[data-rom="4"]')`, 'the library grid')
    await app.choose('[data-rom="4"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    await app.press('Escape')
    await app.waitFor(
      `document.querySelector('[data-screen="library"] [data-rom="4"]')?.dataset.focused === 'true'`,
      'the highlight back on the game that was opened'
    )
  })

  test('and so does the home screen, on the shelf it was opened from', async () => {
    await app.goTo('home')
    await atHome(app)
    // The second card of a shelf: the first could be mistaken for the hero's
    // own game, which is where the highlight starts.
    const card = `[data-shelf="recent"] [data-rom]:nth-of-type(2)`
    await app.waitFor(`document.querySelector('${card}')`, 'the recently added shelf')
    const romId = await app.read<string>(`document.querySelector('${card}').dataset.rom`)
    await app.choose(card)
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    await app.press('Escape')
    await app.waitFor(
      `document.querySelector('[data-shelf="recent"] [data-rom="${romId}"]')?.dataset.focused === 'true'`,
      'the highlight back on the card that was opened'
    )
  })

  test('and so does a collection', async () => {
    await app.goTo('collections')
    await app.choose('[data-collection="10"]')
    await app.waitFor(`document.querySelector('[data-rom="2"]')`, 'the games on the shelf')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    await app.press('Escape')
    await app.waitFor(
      `document.querySelector('[data-rom="2"]')?.dataset.focused === 'true'`,
      'the highlight back on the game that was opened'
    )
  })

  test('and the collections screen, with the lid it was behind still open', async () => {
    // A derived shelf, so the lid that is shut on a fresh visit has to have
    // been carried back as well. See `CollectionsView`.
    const derived = server.virtualCollections[0]
    await app.goTo('collections')
    await app.choose('.group__header[data-open="false"]')
    await app.choose(`[data-collection="${derived.id}"]`)
    await app.waitFor(`document.querySelector('[data-rom]')`, 'the games on the derived shelf')

    await app.press('Escape')
    await app.waitFor(
      `document.querySelector('[data-collection="${derived.id}"]')?.dataset.focused === 'true'`,
      'the highlight back on the collection that was opened'
    )
  })
})

describe('the artwork a library is mostly made of', () => {
  test('a cover is fetched through the main process and decodes', async () => {
    // The one asset path in RomMix, and the reason it exists: RomM serves
    // artwork behind the same token as everything else, so the renderer cannot
    // ask for a cover directly. `assetUrl` hands it a `rommix-img://` URL, and
    // the main process answers that by going to the server — or to the copy it
    // saved. Nothing had ever driven it, because every cover the fake served
    // was null.
    await app.goTo('library')
    await app.waitFor(`document.querySelector('.cover img')`, 'a cover to be drawn')

    const src = await app.read<string>(`document.querySelector('.cover img')?.getAttribute('src')`)
    assert.match(src, /^rommix-img:\/\//, 'a cover should go through the main process')

    // Decoded, not merely requested. A path that answered 404 leaves an `img`
    // in the page looking exactly like this one, and the fallback that replaces
    // it is drawn on an error the test would otherwise never see.
    await app.waitFor(
      `[...document.querySelectorAll('.cover img')].some((one) => one.naturalWidth > 0)`,
      'the picture to arrive and decode'
    )
  })

  test('and a game RomM has no artwork for falls back to its name', async () => {
    // Not every game has a cover, and the tile for one that does not has to say
    // something rather than leave a hole the size of a cover.
    await app.waitFor(
      `document.querySelector('[data-rom="3"] .cover__fallback')`,
      'the fallback for the game with no art'
    )
  })
})

describe('putting a game on a shelf', () => {
  test('the dialog says which shelves this game is already on', async () => {
    // Rom 3 is on none of them — the fake's shelf holds 1 and 2 — so the row
    // starts off, which is the state the toggle below has somewhere to go from.
    await app.goTo('library')
    await app.choose('[data-rom="3"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.choose('[data-action="collections"]')

    const shelf = server.collections[0]
    await app.waitFor(
      `document.querySelector('.overlay [data-collection="${shelf.id}"]')`,
      'the shelves to be listed'
    )
    assert.equal(
      await app.read<string>(
        `document.querySelector('.overlay [data-collection="${shelf.id}"] .status')?.dataset.state`
      ),
      'off',
      'a game that is not on the shelf should not be marked as on it'
    )
  })

  test('choosing one puts the game on it', async () => {
    const shelf = server.collections[0]
    await app.choose(`.overlay [data-collection="${shelf.id}"]`)

    await app.waitFor(
      `document.querySelector('.overlay [data-collection="${shelf.id}"] .status')?.dataset.state === 'ok'`,
      'the shelf to be marked'
    )

    // Asked for by the verb that means add. Two verbs share this path and the
    // screen draws what it believes rather than what the server did, so the
    // shelf itself is what settles it.
    const added = server.asked.filter((one) => one.path === `/api/collections/${shelf.id}/roms`)
    assert.equal(added.at(-1)?.method, 'POST')
    assert.ok(shelf.rom_ids.includes(3), `the shelf holds ${JSON.stringify(shelf.rom_ids)}`)
  })

  test('and choosing it again takes the game off', async () => {
    const shelf = server.collections[0]
    await app.choose(`.overlay [data-collection="${shelf.id}"]`)

    await app.waitFor(
      `document.querySelector('.overlay [data-collection="${shelf.id}"] .status')?.dataset.state === 'off'`,
      'the shelf to be cleared'
    )

    const asked = server.asked.filter((one) => one.path === `/api/collections/${shelf.id}/roms`)
    assert.equal(asked.at(-1)?.method, 'DELETE')
    assert.equal(
      shelf.rom_ids.includes(3),
      false,
      `the shelf still holds ${JSON.stringify(shelf.rom_ids)}`
    )

    // Shut behind itself. This dialog stays open through several answers —
    // unlike the ones that close on the first — and an `Overlay` binds nothing
    // to Back, so the button is the way out and a scenario that walked away
    // would leave the next one escaping through it.
    await app.choose('[data-action="close-collections"]')
    await app.waitFor(`!document.querySelector('.overlay')`, 'the dialog to close')
  })
})

/**
 * RomM's own players, offered beside Play.
 *
 * One button whichever of the two the server offers, and a question only where
 * it offers both. The dialog is as far as this goes: pressing either answer
 * opens RomM's page in a separate window, which is `RommPlayerWindow`'s to
 * test, not the game screen's.
 */
describe('playing a game on RomM instead', () => {
  after(() => server.offerPlayers({ browser: false, stream: false }))

  test('a server that offers both asks which, behind one button', async () => {
    server.offerPlayers({ browser: true, stream: true })
    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(
      `document.querySelector('[data-action="play-on-romm"]')`,
      'the button for RomM to appear'
    )
    // One button on the screen for both players, rather than one each.
    assert.equal(
      await app.read<number>(
        `document.querySelectorAll('.game-hero [data-action="play-on-romm"]').length`
      ),
      1
    )
    assert.equal(
      await app.read<boolean>(
        `[...document.querySelectorAll('.game-hero .btn-row > *')]` +
          `.some((one) => one.textContent.includes(${JSON.stringify(en['game.rommStream'])}))`
      ),
      false,
      'the stream should wait behind the RomM button, not sit beside it'
    )

    await app.choose('[data-action="play-on-romm"]')
    await app.waitFor(
      `document.querySelector('.overlay [data-action="romm-browser"]')?.dataset.focused === 'true'` +
        ` && !!document.querySelector('.overlay [data-action="romm-stream"]')`,
      'both players offered, the browser one first'
    )

    await app.press('Escape')
    await app.waitFor(`!document.querySelector('.overlay')`, 'the dialog to close')
  })
})

describe('saying how far through a game you are', () => {
  test('the dialog opens on the answer already given', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.choose('[data-action="status"]')

    // Nothing has been said about this game, so the row the dialog opens on is
    // the one that means nothing has — which is what makes the answer below a
    // change rather than a repeat.
    await app.waitFor(`document.querySelector('.overlay [data-status]')`, 'the answers')
    await app.waitFor(
      `document.querySelector('.overlay [data-status="none"]')?.dataset.focused === 'true'`,
      'the highlight to open on the answer already given'
    )
  })

  test('choosing one tells RomM, which keeps it', async () => {
    await app.choose('.overlay [data-status="finished"]')

    // The dialog closes on its own: a game has exactly one answer here, so
    // there is nothing further to say once it is given.
    await app.waitFor(`!document.querySelector('.overlay')`, 'the dialog to close')

    // Kept on the server rather than in RomMix, which is the whole point of it
    // — a game marked finished from the sofa is finished in a browser too. The
    // fake merges the patch rather than replacing the object, so this also says
    // nothing else about the game was cleared on the way.
    const rom = server.roms.find((one) => one.id === 2)
    assert.equal(rom?.rom_user.status, 'finished')
    assert.equal(rom?.rom_user.rom_id, 2, 'the rest of what RomM holds should survive the patch')
  })

  test('and the dialog opens on it the next time', async () => {
    await app.choose('[data-action="status"]')
    await app.waitFor(
      `document.querySelector('.overlay [data-status="finished"]')?.dataset.focused === 'true'`,
      'the answer given last time'
    )
    // By its own button. An `Overlay` binds nothing to Back, so in every dialog
    // but the handful that bind it themselves the way out is a button.
    await app.choose('[data-action="close-status"]')
    await app.waitFor(`!document.querySelector('.overlay')`, 'the dialog to close again')
  })
})

/**
 * The achievements of a game, which come from two answers and one account.
 *
 * The set belongs to the game and the earned half belongs to the user, and
 * RomMix joins them — `achievements.test.ts` is where that join is pinned,
 * because every way it can be wrong draws the same page of locked badges.
 * What is left for here is the part that has to cross the bridge: the tab
 * exists for a game RetroAchievements covers, its badges are fetched through
 * the authenticated protocol like any other picture, and the row the user has
 * earned is the one drawn as earned.
 */
describe('the achievements of a game', () => {
  test('the tab draws the set, marking the one already earned', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.choose('[data-tab="achievements"]')

    await app.waitFor(`document.querySelector('.achievement')`, 'the achievements')
    assert.deepEqual(
      await app.read<string[]>(
        `[...document.querySelectorAll('.achievement')].map((one) => one.dataset.earned)`
      ),
      ['true', 'false', 'false'],
      'the earned achievement is the first of the set the fake holds'
    )
  })

  test('and each row says which of the two it is, in a word', async () => {
    // The badge and the ground do not settle it — a locked badge is the same
    // picture in grey, and neither reads across a room. See `AchievementsTab`.
    assert.deepEqual(
      await app.read<string[]>(
        `[...document.querySelectorAll('.achievement .status--badge')].map(
           (one) => one.textContent
         )`
      ),
      [en['achievements.earned'], en['achievements.locked'], en['achievements.locked']]
    )
  })

  test('and the pad can walk the set, which is the only way past the fold', async () => {
    // Nothing here is pressable, so nothing here took the highlight — and a
    // list the highlight cannot enter is a list that never scrolls: the set is
    // longer than the panel on every game RetroAchievements covers properly.
    // `choose` walks the pad there and presses A, which here does nothing —
    // that being the point of a row with no `onSelect`. Arriving is the whole
    // assertion.
    await app.choose('.achievement[data-achievement="13"]')
    await app.waitFor(
      `document.querySelector('.achievement[data-achievement="13"]')?.dataset.focused === 'true'`,
      'the last achievement to be reachable'
    )
  })

  test('and says where they are actually earned, RomMix not being what earns them', async () => {
    // Generic here: this game is not on the disk, so no emulator has been
    // settled for it. The named version is the same line with the emulator in
    // it — see `AchievementsTab`.
    assert.equal(
      await app.read<string | null>(`document.querySelector('.achievements__note')?.textContent`),
      en['achievements.earnedInEmulator']
    )
  })

  test('and the badges arrive as pictures rather than as broken paths', async () => {
    // Through `rommix-img://` like a cover: RetroAchievements' own host is
    // named in the same payload and is exactly what the renderer cannot ask.
    await app.waitFor(
      `[...document.querySelectorAll('.achievement__badge')].every((one) => one.naturalWidth > 0)`,
      'every badge to decode'
    )
  })

  test('and a game it does not cover has no tab at all', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="3"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.waitFor(`document.querySelector('[data-tab="details"]')`, 'the tabs')

    assert.equal(
      await app.read<boolean>(`Boolean(document.querySelector('[data-tab="achievements"]'))`),
      false,
      'a game RetroAchievements has nothing for was given the tab anyway'
    )
  })
})

/**
 * How long a game has taken, which is two numbers from two places.
 *
 * The time played is added up from the sessions RomM holds — every device's,
 * not this one's — so nothing here can be read off the game the server sent;
 * it is a request of its own, walked in pages, and summed on the way. The
 * other half comes with the game and is an average of strangers' reports.
 *
 * Both are drawn as rows of the Details tab and left out entirely where there
 * is nothing to say, which is the third thing asserted: a homebrew game
 * matched to nothing would otherwise carry two rows saying zero.
 */
describe('how long a game has taken', () => {
  /** What a row of the Details tab says, by the label beside it. */
  const fact = (label: string): Promise<string | null> =>
    app.read<string | null>(
      `[...document.querySelectorAll('.kv__row')]
         .find((row) => row.querySelector('dt')?.textContent?.includes(${JSON.stringify(label)}))
         ?.querySelector('dd')?.textContent ?? null`
    )

  test('the time played is the sum of every session the server holds', async () => {
    // Two sessions rather than one: the number drawn is a total, and one
    // session cannot tell a sum from a copy. On the one game the fake holds a
    // How Long To Beat figure for, so both rows are read off the same screen —
    // and away from the game `what a game says about itself` reads, which is
    // about a game nobody has played.
    server.holdPlaySession({ romId: 1, seconds: 2 * 3600 })
    server.holdPlaySession({ romId: 1, seconds: 3600 })

    await app.goTo('library')
    await app.choose('[data-rom="1"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    await app.waitFor(
      `[...document.querySelectorAll('.kv__row dt')].some((one) =>
         one.textContent?.includes(${JSON.stringify(en['details.played'])}))`,
      'the time played'
    )
    assert.equal(
      (await fact(en['details.played']))?.replace(/\s/gu, ' '),
      '3 hours',
      'the two sessions were not added up'
    )
  })

  test('and beside it, what the game takes most people', async () => {
    assert.equal(
      (await fact(en['details.toBeat']))?.replace(/\s/gu, ' '),
      '9 hours',
      'the figure RomM carries with the game was not drawn'
    )
  })

  test('and a game with neither is given neither row', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.waitFor(`document.querySelector('.kv__row')`, 'the details')

    assert.equal(await fact(en['details.toBeat']), null, 'a game RomM knows nothing about')
    assert.equal(await fact(en['details.played']), null, 'a game nobody has played')
  })
})

/**
 * The manual tab, which is a PDF drawn by the browser rather than by RomMix.
 *
 * Three things have to be true at once for a page of it to appear, and not one
 * of them can be seen from a unit test: the viewer is a Chromium plugin and off
 * unless `plugins` asks for it, the frame is a source the page's own CSP has to
 * allow, and the bytes arrive over the authenticated protocol with a content
 * type the viewer will accept. Any of the three wrong draws the same empty
 * rectangle.
 *
 * What is asserted is therefore the frame's address and the request behind it.
 * The page inside belongs to a plugin on an origin of its own, so nothing in
 * this document can read it — see `manualPdf` in the fake, which is a real PDF
 * for the half of this that only a person looking at a screenshot can judge.
 */
describe('reading the manual of a game', () => {
  /** The asset path of the manual RomM holds for the game these scenarios open. */
  const manual = (): string =>
    manualPath(server.roms.find((one) => one.id === 2)?.path_manual ?? null) ?? ''

  /** Whether the server has been asked for a path yet, given a moment to be. */
  const asked = async (path: string): Promise<boolean> => {
    for (let tries = 0; tries < 100; tries += 1) {
      if (server.asked.some((one) => one.path === path)) return true
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    }
    return false
  }

  /** The frame's address, which is the only thing that says which page it is on. */
  const frameSrc = (): Promise<string> =>
    app.read<string>(`document.querySelector('.viewer__page')?.src ?? ''`)

  test('the tab is a row, and pressing it hands the manual the screen', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.choose('[data-tab="manual"]')

    // A page inside the panel is a postcard under a banner and a strip of
    // tabs, so the tab offers the manual rather than drawing it. See
    // `ShotViewer`, which the viewer this opens is shaped after.
    await app.waitFor(`document.querySelector('[data-action="read-manual"]')`, 'the row')
    assert.equal(
      await app.read<boolean>(`Boolean(document.querySelector('.viewer__page'))`),
      false,
      'the manual should not be drawn until it is asked for'
    )

    await app.choose('[data-action="read-manual"]')
    await app.waitFor(`document.querySelector('.viewer__page')`, 'the manual')

    const src = await frameSrc()
    assert.ok(
      src.includes(encodeURIComponent(manual())),
      `the frame was pointed at ${JSON.stringify(src)}`
    )
    // Without these the viewer draws its own toolbar along the top — a row of
    // small mouse targets on a screen driven with a pad — and fits the page to
    // the width, which puts the rest of it behind a scrollbar nothing here can
    // reach.
    assert.ok(src.endsWith('#toolbar=0&view=Fit&page=1'), `the frame asked for ${src}`)

    // And the file was actually fetched, which is the half the address cannot
    // say: a frame Chromium refused to load asks the main process for nothing,
    // and the main process asks the server for nothing in turn. Waited for
    // here rather than read once, because the frame fetches on its own time.
    assert.ok(await asked(manual()), 'nothing ever asked the server for the manual')
  })

  test('and the two buttons beside it turn the page', async () => {
    // Page one, so there is nowhere back to go: a manual that opened on a page
    // it could walk off the front of would be a manual with no first page.
    assert.equal(
      await app.read<string>(
        `document.querySelector('[data-action="manual-previous"]').dataset.disabled`
      ),
      'true',
      'the way back was open on the first page'
    )

    await app.choose('[data-action="manual-next"]')
    await app.waitFor(
      `document.querySelector('.viewer__page').src.endsWith('page=2')`,
      'the second page'
    )

    await app.choose('[data-action="manual-previous"]')
    await app.waitFor(
      `document.querySelector('.viewer__page').src.endsWith('page=1')`,
      'the first page again'
    )
  })

  test('and B puts the page down, leaving the game where it was', async () => {
    // The same button that leaves a screenshot, on a layer of its own — and
    // not the one that leaves the game screen, which is still what B means
    // once the manual is closed.
    await app.press('Escape')
    await app.waitFor(`!document.querySelector('.viewer__page')`, 'the manual to close')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen still')
  })

  test('and a game the server has no manual for has no tab at all', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="3"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.waitFor(`document.querySelector('[data-tab="details"]')`, 'the tabs')

    assert.equal(
      await app.read<boolean>(`Boolean(document.querySelector('[data-tab="manual"]'))`),
      false,
      'a game with no manual was given the tab anyway'
    )
  })
})

/**
 * The screenshots tab and the viewer it opens into.
 *
 * The one tab whose contents are pictures rather than rows, and the only place
 * in RomMix where a focus layer is raised over a screen that is not a dialog.
 * Neither had ever been drawn: the fake served every game with an empty
 * `merged_screenshots`, so the tab was the empty state and nothing else.
 */
describe('looking at the screenshots of a game', () => {
  /** What RomM says this game's pictures are, in the order the tab draws them. */
  const shots = (): string[] => server.roms.find((one) => one.id === 2)?.merged_screenshots ?? []

  /** The viewer is showing this one. Its `src` is the only thing that says so. */
  const showing = (path: string, what: string): Promise<void> =>
    app.waitFor(
      `document.querySelector('.viewer__image')?.src.includes(${JSON.stringify(
        encodeURIComponent(path)
      )})`,
      what
    )

  test('the tab draws one thumbnail per shot, and they decode', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.choose('[data-tab="screenshots"]')

    await app.waitFor(`document.querySelector('.shot')`, 'the thumbnails')
    const drawn = await app.read<string[]>(
      `[...document.querySelectorAll('.shot')].map((one) => one.dataset.shot)`
    )
    assert.deepEqual(drawn, shots(), `the tab drew ${JSON.stringify(drawn)}`)

    // Arrived rather than merely asked for. These go through `rommix-img://`
    // like a cover does, and a path the main process could not answer leaves a
    // grid of buttons that look exactly like these with nothing in them.
    await app.waitFor(
      `[...document.querySelectorAll('.shot__image')].every((one) => one.naturalWidth > 0)`,
      'every thumbnail to decode'
    )
  })

  test('pressing one opens it as large as the screen will show it', async () => {
    await app.choose(`[data-shot="${shots()[0]}"]`)
    await showing(shots()[0], 'the shot that was pressed')
    await app.waitFor(
      `document.querySelector('.viewer__image').naturalWidth > 0`,
      'the full picture'
    )
  })

  test('and the walk through the set comes round at both ends', async () => {
    // A run of presses on one button, which is how a set is looked through on a
    // pad. Focus opens on next for that reason, so this is the button already
    // under the thumb.
    await app.choose('[data-action="shot-next"]')
    await showing(shots()[1], 'the second shot')

    for (let step = 1; step < shots().length; step += 1) {
      await app.choose('[data-action="shot-next"]')
    }
    await showing(shots()[0], 'the first shot, one lap later')

    // The other end, which the first half cannot show: a viewer that stopped
    // here rather than wrapping reads as one that has stuck.
    await app.choose('[data-action="shot-previous"]')
    await showing(shots()[shots().length - 1], 'the last shot, backwards past the start')
  })

  test('Back closes the picture and leaves the game where it was', async () => {
    // The viewer binds Back itself, on a layer of its own. Without that layer
    // the same press would be the game screen's, and a look at a screenshot
    // would end in the library.
    await app.press('Escape')
    await app.waitFor(`!document.querySelector('.viewer')`, 'the viewer to close')
    await app.waitFor(
      `document.querySelector('[data-screen="game"]')`,
      'the game screen to still be there'
    )
  })

  test('a game RomM holds no shots for says so', async () => {
    await app.goTo('library')
    // The game the fake serves without artwork, which is also the one without
    // pictures — an empty tab has to say something rather than be a blank card.
    await app.choose('[data-rom="3"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.choose('[data-tab="screenshots"]')
    await app.waitFor(`document.querySelector('.panel__body .empty')`, 'the empty tab')
    assert.equal(
      await app.read<number>(`document.querySelectorAll('.shot').length`),
      0,
      'a game with no screenshots should draw no thumbnails'
    )
  })
})

/**
 * Wait for RomM to have caught up with a press.
 *
 * The heart is filled in the moment it is pressed, before the server has been
 * asked — deliberately, see `useGameMarks` — so what is drawn says nothing
 * about the shelf. And a first favourite is two calls, so a scenario that read
 * the collections between them found the shelf made and empty: a real
 * intermediate state, and not a fault on either side. It is what a runner slow
 * enough to lose the race actually saw.
 */
const settles = async (what: string, done: () => boolean): Promise<void> => {
  const until = Date.now() + SETTLE_TIMEOUT_MS
  while (!done() && Date.now() < until) {
    await new Promise((wait) => setTimeout(wait, POLL_MS))
  }
  assert.ok(done(), `timed out waiting for ${what}`)
}

/**
 * The heart, which is the one mark RomM has no field for.
 *
 * A favourite is a membership of an ordinary collection that RomM calls the
 * favourites one by its name — so the first press of the heart *creates* a
 * collection, on a multipart POST that nothing else in RomMix makes. The fake
 * had no route for it, and the screen it is pressed on had never been asked.
 */
describe('marking a game a favourite', () => {
  test('a library nobody has favourited anything in has no shelf for it', async () => {
    assert.equal(
      server.collections.some((one) => one.is_favorite),
      false,
      'the fixtures should start with no favourites shelf'
    )

    // And the home screen draws no row for one: an empty shelf is left out
    // rather than drawn empty, which is what makes its arrival below the whole
    // of the assertion.
    await app.goTo('home')
    await app.waitFor(`document.querySelector('[data-shelf="recent"]')`, 'the home shelves')
    assert.equal(
      await app.read<boolean>(`Boolean(document.querySelector('[data-shelf="favourites"]'))`),
      false
    )
  })

  test('pressing it makes the shelf and puts the game on it', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="1"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')

    // Off to begin with, and it has to have been answered before it can be
    // pressed: the button is disabled while RomMix does not yet know which way
    // it is set.
    await app.waitFor(
      `document.querySelector('[data-action="favourite"]')?.dataset.disabled !== 'true'`,
      'the heart to know which way it is set'
    )
    await app.choose('[data-action="favourite"]')

    await app.waitFor(
      `document.querySelector('[data-action="favourite"]')?.dataset.on === 'true'`,
      'the heart to fill in'
    )

    // Made on the server rather than remembered here, which is the whole point
    // of a mark that lives on RomM: the shelf did not exist a moment ago.
    await settles('the game to reach the shelf on RomM', () =>
      Boolean(server.collections.find((one) => one.is_favorite)?.rom_ids.length)
    )
    const shelf = server.collections.find((one) => one.is_favorite)
    assert.ok(shelf, 'the press should have created the favourites shelf')
    assert.deepEqual(shelf.rom_ids, [1])
  })

  test('and the home screen draws the shelf it just made', async () => {
    await app.goTo('home')
    await app.waitFor(
      `document.querySelector('[data-shelf="favourites"] [data-rom="1"]')`,
      'the game on the favourites shelf'
    )

    // The shelf, not the library: RomM answers `favorite=true` from that one
    // collection, so a row drawn from any other query would hold every game
    // here and say nothing.
    const drawn = await app.read<string[]>(
      `[...document.querySelectorAll('[data-shelf="favourites"] [data-rom]')].map(
         (one) => one.dataset.rom
       )`
    )
    assert.deepEqual(drawn, ['1'])
  })

  test('and pressing it again takes the game off, leaving the shelf behind', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="1"]')
    await app.waitFor(
      `document.querySelector('[data-action="favourite"]')?.dataset.on === 'true'`,
      'the heart, still filled in from last time'
    )
    await app.choose('[data-action="favourite"]')
    await app.waitFor(
      `document.querySelector('[data-action="favourite"]')?.dataset.on !== 'true'`,
      'the heart to empty'
    )

    // The shelf stays, because RomM keeps it: what changed is the membership.
    // A second collection here would mean the create call ran twice, which is
    // the failure this is really watching for.
    await settles('the game to come off the shelf on RomM', () =>
      server.collections.some((one) => one.is_favorite && one.rom_ids.length === 0)
    )
    const shelves = server.collections.filter((one) => one.is_favorite)
    assert.equal(shelves.length, 1, 'it should not have made a second shelf')
    assert.deepEqual(shelves[0].rom_ids, [])
  })
})

/**
 * Where downloaded games are written, and where RomMix keeps its own folder.
 *
 * Two settings that move files rather than change how something is drawn, and
 * neither had been driven. The first is asked about before it takes effect —
 * both directions have a consequence that shows up on another screen entirely —
 * and the question is the part worth testing: it is what stands between one
 * press and a library the emulators stop reading.
 */
describe('moving where games are kept', () => {
  const storage = (): Promise<string> =>
    app.read<string>(`(await window.rommix.system.settings()).romStorage`)

  test('changing it asks first, and holds the answer until it is agreed to', async () => {
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-tab="games"]')`, 'the settings tabs')
    await app.choose('[data-tab="games"]')
    await app.waitFor(`document.querySelector('[data-option="rommix"]')`, 'the storage control')
    assert.equal(await storage(), 'rommix', 'the fixtures should start on the shared folder')

    await app.choose('[data-option="emulator"]')
    await app.waitFor(`document.querySelector('.overlay')`, 'the question')

    // Held, not applied: the dialog is up and the setting is what it was. A
    // control that wrote first and asked afterwards would be explaining a
    // change that had already happened.
    assert.equal(await storage(), 'rommix')
  })

  test('and staying put leaves the control where it was', async () => {
    await app.choose('[data-action="storage-keep"]')
    await app.waitFor(`!document.querySelector('.overlay')`, 'the question to close')

    // The control follows the setting rather than the press, so the row that
    // was pressed does not stay lit after the answer was no.
    await app.waitFor(
      `document.querySelector('[data-option="rommix"]')?.dataset.active === 'true'`,
      'the shared folder to still be the one in force'
    )
    assert.equal(await storage(), 'rommix')
  })

  test('agreeing moves the library into each emulator’s own folder', async () => {
    await app.choose('[data-option="emulator"]')
    await app.waitFor(`document.querySelector('.overlay')`, 'the question again')
    await app.choose('[data-action="storage-confirm"]')

    await app.waitFor(
      `(await window.rommix.system.settings()).romStorage === 'emulator'`,
      'the setting to change'
    )
    await app.waitFor(
      `document.querySelector('[data-option="emulator"]')?.dataset.active === 'true'`,
      'the control to agree with it'
    )
  })

  test('and back again, which is the other half of the question', async () => {
    // Both directions are asked about and the two are not the same question —
    // one warns that a download stops counting when a platform is repointed,
    // the other that no emulator reads the shared folder until it is told to.
    await app.choose('[data-option="rommix"]')
    await app.waitFor(`document.querySelector('.overlay')`, 'the other direction')
    await app.choose('[data-action="storage-confirm"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).romStorage === 'rommix'`,
      'the setting to come back'
    )
  })
})

describe('the folder RomMix keeps everything in', () => {
  test('it is named on the screen, and pinned where the environment set it', async () => {
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-tab="system"]')`, 'the settings tabs')
    await app.choose('[data-tab="system"]')
    await app.waitFor(`document.querySelector('[data-field="root"]')`, 'the folder')

    // The folder in force, not the default one: a box that showed where RomMix
    // would keep its files by default, while it is keeping them somewhere else,
    // is worse than not naming a folder at all.
    const root = await app.read<{ current: string; fromEnvironment: boolean }>(
      `await window.rommix.system.root()`
    )
    assert.equal(
      await app.read<string>(`document.querySelector('[data-field="root"]')?.value`),
      root.current
    )

    // And it cannot be moved from here, because `ROMMIX_HOME` wins over the
    // pointer file this button writes — so moving it would report success and
    // be ignored on the next launch. Every application in this suite is run
    // that way, which is also why the move itself is `root.test.ts` rather
    // than a scenario.
    assert.equal(root.fromEnvironment, true, 'the harness pins this with ROMMIX_HOME')
    await app.waitFor(
      `document.querySelector('[data-action="move-root"]')?.dataset.disabled === 'true'`,
      'the move to be off'
    )
  })

  test('and the pre-flight check can be run again, and says what it found', async () => {
    await app.waitFor(`document.querySelector('[data-action="recheck-system"]')`, 'the check')

    // Almost every failure in RomMix is something about the machine rather
    // than about RomMix, and this is the button that goes and looks again
    // after the machine has been changed. It used to redraw the same list
    // silently, which on a machine where nothing had changed was
    // indistinguishable from a button that does nothing — so what is waited
    // for here is it saying so.
    await app.choose('[data-action="recheck-system"]')
    await app.waitFor(`document.querySelector('.toast')`, 'what the check found')
    await app.waitFor(
      `document.querySelector('[data-action="recheck-system"]')?.dataset.disabled === 'false'`,
      'the button to come back'
    )
  })
})

/**
 * The room left where the games go.
 *
 * The figure itself belongs to whatever drive the suite is running on, so what
 * is asserted is the seam: `statfs` in the main process, `DriveSpace` across
 * the bridge, one row per drive on the screen a download is watched from. The
 * rules behind it — which folders are one drive, and what a folder that is not
 * there yet answers — are `disk.test.ts`'s.
 */
describe('the room left where the games go', () => {
  test('the downloads screen draws a row per drive the machine reports', async () => {
    await app.goTo('downloads')
    await app.waitFor(`document.querySelector('[data-drive]')`, 'the drives panel')

    const drawn = await app.read<string[]>(
      `[...document.querySelectorAll('[data-drive]')].map((row) => row.dataset.drive)`
    )
    const measured = await app.read<string[]>(
      `(await window.rommix.system.drives()).map((drive) => drive.path)`
    )

    assert.deepEqual(drawn, measured)
    // The folder the games land in rather than the one RomMix keeps its
    // configuration in: what this figure is for is the download about to be
    // started, and those are not always the same drive.
    assert.ok(
      drawn.every((path) => path.endsWith('/roms')),
      `the drives are measured somewhere other than the ROM folder: ${drawn.join(', ')}`
    )
  })

  test('and says how much of it is left, in figures rather than bytes', async () => {
    const free = await app.read<string>(
      `document.querySelector('[data-drive] .drive__free')?.textContent ?? ''`
    )
    const total = await app.read<string>(
      `document.querySelector('[data-drive] .drive__total')?.textContent ?? ''`
    )

    // A number and a unit, which is what `formatBytes` makes of a figure the
    // bridge carried as a number. A row saying "NaN" or "[object Object]" is
    // what this is here to catch.
    assert.match(free, /\d+(\.\d+)?\s(B|KB|MB|GB|TB|PB)/)
    assert.match(total, /\d+(\.\d+)?\s(B|KB|MB|GB|TB|PB)/)
  })
})

/**
 * The language, changed from the screen that offers it.
 *
 * Four catalogues are checked against each other by `npm test` — every key in
 * one is a key in the others — and not one of them had ever been drawn. What
 * that leaves untested is the part between a catalogue and a screen: the
 * setting reaching the renderer, and every label being read through `t` rather
 * than written into the JSX in English.
 */
describe('reading it in another language', () => {
  test('choosing one redraws what is on screen, without a restart', async () => {
    await app.goTo('settings')
    // The strip keeps whichever tab was last opened, and the scenarios above
    // leave it on another one.
    await app.waitFor(`document.querySelector('[data-tab="general"]')`, 'the settings tabs')
    await app.choose('[data-tab="general"]')
    await app.waitFor(`document.querySelector('[data-option="fr"]')`, 'the languages')

    // The menu rather than anything on the settings page itself: it is drawn by
    // the shell, so a language that reached only the screen that set it would
    // still pass. The label is compared against the catalogue rather than a
    // sentence typed here, so a wording change is not a broken test.
    await app.choose('[data-option="fr"]')
    await app.waitFor(
      `document.querySelector('[data-route="settings"]')?.title === ${JSON.stringify(
        fr['nav.settings']
      )}`,
      'the menu to come back in French'
    )
    await app.waitFor(
      `(await window.rommix.system.settings()).language === 'fr'`,
      'the choice to be kept'
    )
  })

  test('and it goes back, which is the half a one-way switch would hide', async () => {
    // Still findable while the screen is in a language the test does not read,
    // which is what the handles are for.
    await app.choose('[data-option="en"]')
    await app.waitFor(
      `document.querySelector('[data-route="settings"]')?.title === ${JSON.stringify(
        en['nav.settings']
      )}`,
      'the menu in English again'
    )

    // Left as it was found: every scenario after this one shares the
    // application, and the language it starts in is the machine's own.
    await app.choose('[data-option="auto"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).language === 'auto'`,
      'the language to be handed back to the system'
    )
  })
})

/**
 * The theme, which is every colour on every screen.
 *
 * `npm test` checks that each name in `THEMES` is a stylesheet that exists and
 * is imported. What it cannot reach is the part that makes one arrive: the
 * setting crossing the bridge, the attribute on the root element, and the
 * preview that is written straight onto it while the dialog is open — a
 * preview left standing is the whole interface in a theme nobody chose.
 */
describe('the theme the interface is drawn in', () => {
  test('the highlight previews a theme without saving it', async () => {
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-tab="general"]')`, 'the settings tabs')
    await app.choose('[data-tab="general"]')
    await app.choose('[data-action="theme"]')
    await app.waitFor(`document.querySelector('[data-choice="gameboy"]')`, 'the themes')

    const ground = await app.read<string>(`getComputedStyle(document.body).backgroundColor`)

    // The pointer moves the highlight without pressing anything, which is
    // exactly what the preview hangs on — see `Choice`.
    await app.hover('[data-choice="gameboy"]')
    await app.waitFor(
      `document.documentElement.dataset.theme === 'gameboy'`,
      'the screen behind the dialog to be drawn in the theme under the highlight'
    )

    // And that the palette behind the attribute arrived with it. `npm test`
    // reads the stylesheets off the disk, where a folder nothing imports into
    // the page looks exactly like one that is loaded — so the ground is read
    // before and after, and the claim is that it moved rather than what it
    // moved to. The colour is the theme file's to tune.
    await app.waitFor(
      `getComputedStyle(document.body).backgroundColor !== ${JSON.stringify(ground)}`,
      'the palette under the attribute, not only the attribute'
    )

    assert.equal(
      await app.read<string>(`(await window.rommix.system.settings()).theme`),
      'midnight',
      'a theme was saved by walking past it'
    )
  })

  test('and leaving the dialog puts back the one in force', async () => {
    await app.press('Escape')

    await app.waitFor(
      `document.documentElement.dataset.theme === 'midnight'`,
      'the theme that was in force'
    )
  })

  test('choosing one keeps it, and redraws everything without a restart', async () => {
    await app.choose('[data-action="theme"]')
    await app.choose('[data-choice="gameboy"]')

    await app.waitFor(`document.documentElement.dataset.theme === 'gameboy'`, 'the new theme')
    await app.waitFor(
      `(await window.rommix.system.settings()).theme === 'gameboy'`,
      'the choice to be kept'
    )

    // Left as it was found: the scenarios after this one share the application.
    await app.choose('[data-action="theme"]')
    await app.choose('[data-choice="midnight"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).theme === 'midnight'`,
      'the theme to be put back'
    )
  })
})

/**
 * The screen RomMix opens on, which until now nothing had read.
 *
 * Everything here is drawn before anybody has pressed anything, so a shelf
 * asked for with the wrong words, or a hero taken from the wrong end of one, is
 * the first thing a new player sees and the last thing anything would catch.
 */
describe('the home screen', () => {
  test('each shelf is a query of its own, in the words that make it that shelf', async () => {
    await app.goTo('home')
    await app.waitFor(`document.querySelector('[data-shelf="recent"]')`, 'the shelves')

    // Three requests rather than one library sorted three ways in the page. A
    // shelf is twenty games off a server holding thousands, and these words are
    // what makes them the right twenty — a shelf filled by filtering whatever
    // arrived would agree with a fake this size and hold the wrong games on
    // anything real.
    const shelves: [string, string[]][] = [
      ['continue playing', ['last_played=true']],
      ['favourites', ['favorite=true']],
      ['recently added', ['order_by=created_at', 'order_dir=desc']]
    ]
    for (const [shelf, marks] of shelves) {
      assert.ok(
        server.asked.some(
          (one) =>
            one.path.startsWith('/api/roms?') && marks.every((mark) => one.path.includes(mark))
        ),
        `the ${shelf} shelf should have been asked for with ${marks.join(' and ')}`
      )
    }
  })

  test('the hero is the head of the first shelf holding anything, and says which', async () => {
    // Not a game picked out on its own: the banner is the first tile of the
    // first shelf, and the line above it names that shelf. A hero labelled
    // "Continue playing" over the newest game in the library is the one failure
    // here that looks entirely reasonable.
    const shelved = await app.read<string>(
      `document.querySelector('[data-shelf="continue"] .card__title')?.textContent`
    )
    assert.equal(
      await app.read<string>(`document.querySelector('.hero__title')?.textContent`),
      shelved
    )
    assert.equal(
      await app.read<string>(`document.querySelector('.hero__reason')?.textContent`),
      en['home.continuePlaying']
    )
  })

  test('and it opens that game rather than being a picture of one', async () => {
    // Focusable, and what the highlight opens on: this is the only screen in
    // RomMix where the first thing under it is not a button, so a hero that
    // draws and does nothing is a press into a page that appears to be stuck.
    const title = await app.read<string>(`document.querySelector('.hero__title')?.textContent`)
    await app.choose('.hero')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    assert.equal(
      await app.read<string>(`document.querySelector('.game-hero__title')?.textContent`),
      title
    )
  })
})

describe('the end of the library', () => {
  test('a grid with no more pages behind it says how many that was', async () => {
    await app.goTo('library')
    await app.waitFor(`document.querySelector('[data-rom="1"]')`, 'the grid')

    // The grid pages on a sentinel below it, so "nothing more is coming" is a
    // statement rather than the absence of one — without it a library that has
    // been read to the end is indistinguishable from one still fetching.
    await app.waitFor(
      `[...document.querySelectorAll('.empty')].some(
         (one) => one.textContent?.includes(${JSON.stringify(String(server.roms.length))})
       )`,
      'the line saying that is all of them'
    )
  })

  test('and a search matching nothing says so rather than drawing an empty grid', async () => {
    await app.press('Search')
    await app.waitFor(`document.activeElement?.tagName === 'INPUT'`, 'the caret in the box')
    // A word no game here is called, so the server answers with an empty page
    // rather than with an error: an empty grid and a failed request look the
    // same from the sofa, and only one of them is worth a message about the
    // search.
    await app.type('zzzz')

    await app.waitFor(`!document.querySelector('[data-rom]')`, 'the grid to empty')
    await app.waitFor(
      `[...document.querySelectorAll('.empty')].some(
         (one) => one.textContent === ${JSON.stringify(en['library.noMatches'])}
       )`,
      'the screen to say nothing matched'
    )

    // Out of the field, and out of the search: while it holds the caret the
    // keyboard handler stands down, and every scenario after this one shares
    // the screen it is left on.
    await app.press('Escape')
    await app.waitFor(`document.activeElement?.tagName !== 'INPUT'`, 'the caret to come back')
    await app.goTo('home')
  })
})

/**
 * The details tab, which is the whole of what RomM knows about a game that the
 * banner does not already show.
 *
 * Built as a list and filtered rather than written as conditional rows — see
 * `DetailsTab` — and the filter is the part worth driving: RomM's metadata is
 * only as complete as whatever a game was matched against, so the tab has to be
 * right about a game it knows four things about as well as about one it knows
 * everything about.
 */
describe('what a game says about itself', () => {
  /** The game the tab below is read off, as the fake serves it. */
  const rom = (): (typeof server.roms)[number] => {
    const found = server.roms.find((one) => one.id === 2)
    assert.ok(found, 'the fixtures should hold that game')
    return found
  }

  /** The labels down the left of the tab, in the order it drew them. */
  const labels = (): Promise<string[]> =>
    app.read<string[]>(
      `[...document.querySelectorAll('.kv--columns .kv__row dt')].map((one) => one.textContent)`
    )

  /** What it wrote beside one of them. */
  const valueOf = (label: string): Promise<string | undefined> =>
    app.read<string | undefined>(
      `[...document.querySelectorAll('.kv--columns .kv__row')].find(
         (row) => row.querySelector('dt')?.textContent === ${JSON.stringify(label)}
       )?.querySelector('dd')?.textContent`
    )

  test('it draws what the server sent and leaves out what it did not', async () => {
    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('[data-screen="game"]')`, 'the game screen')
    await app.waitFor(`document.querySelector('.kv--columns')`, 'the details')

    // The fake holds no company and no franchise for this game, and nobody has
    // played it — so those rows are absent rather than blank. A tab that drew
    // them empty would be a column of labels with nothing beside them, which
    // reads as data that failed to arrive.
    assert.deepEqual(await labels(), [
      en['details.genres'],
      en['details.released'],
      en['details.players'],
      en['details.modes'],
      en['details.regions'],
      en['details.languages']
    ])

    // And the values are the server's own, rather than something the screen
    // worked out: these are lists RomM sends and RomMix only joins up.
    assert.equal(await valueOf(en['details.players']), rom().metadatum.player_count)
    assert.equal(await valueOf(en['details.modes']), rom().metadatum.game_modes.join(', '))
    assert.equal(await valueOf(en['details.languages']), rom().languages.join(', '))
    // The two that moved off the banner, which is the point of them being
    // here: a well-matched game drew ten chips under its title.
    assert.equal(await valueOf(en['details.genres']), rom().metadatum.genres.join(', '))
    assert.equal(await valueOf(en['details.regions']), rom().regions.join(', '))
  })

  test('and the line under the title is the other half of that filter', async () => {
    // The banner answers whether to play this now; the tab above answers which
    // copy it is. A fact on both is a fact read twice on one screen, and the
    // line under a well-matched title used to run to ten chips — so what is
    // asserted is the absence, chip by chip, of what moved here.
    const chips = await app.read<string[]>(
      `[...document.querySelectorAll('.game-hero__meta .chip')].map((one) => one.textContent)`
    )

    assert.ok(
      chips.some((chip) => chip.includes(rom().platform_display_name)),
      `the platform should still be there, among ${JSON.stringify(chips)}`
    )
    for (const moved of [...rom().metadatum.genres, ...rom().regions]) {
      assert.equal(
        chips.some((chip) => chip.includes(moved)),
        false,
        `${moved} is on the Details tab now and should not also be a chip`
      )
    }
  })

  test('and nothing about a copy on this disk, because there is not one', async () => {
    // The second half of the same filter, from the other side: the facts about
    // the copy here — where it was installed, what it weighs, which emulator's
    // library holds it — belong to a game that has been downloaded, and this
    // one never has.
    const drawn = await labels()
    for (const absent of [
      en['details.installedTo'],
      en['details.systemFolder'],
      en['details.downloadedFor'],
      en['details.onDisk'],
      en['details.downloaded']
    ]) {
      assert.equal(
        drawn.includes(absent),
        false,
        `${absent} should not be on a game that is not here`
      )
    }
  })

  test('the date is written the way Settings says, on the screen that shows one', async () => {
    // The one setting whose effect is on every other screen. It reaches the
    // renderer through `createI18n`, so a format kept but never handed on is a
    // row in Settings that changes nothing anybody can see — and this tab is
    // where a date is actually read.
    const asFound = await valueOf(en['details.released'])
    assert.equal(
      asFound,
      dateFormatters('en', 'dmy').date(new Date(rom().metadatum.first_release_date as number))
    )

    // Arrived at from another screen, so the strip is on General — the tab it
    // opens with — and the walk goes straight down the page rather than in by
    // way of the strip.
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-option="iso"]')`, 'the date formats')
    await app.choose('[data-option="iso"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).dateFormat === 'iso'`,
      'the format to be kept'
    )

    await app.goTo('library')
    await app.choose('[data-rom="2"]')
    await app.waitFor(`document.querySelector('.kv--columns')`, 'the details again')
    assert.equal(
      await valueOf(en['details.released']),
      dateFormatters('en', 'iso').date(new Date(rom().metadatum.first_release_date as number))
    )

    // Back to the default, since every scenario after this one shares the
    // application and more than one of them reads a date off a screen.
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-option="dmy"]')`, 'the date formats again')
    await app.choose('[data-option="dmy"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).dateFormat === 'dmy'`,
      'the format to go back'
    )
  })
})

/**
 * The address for a phone, which is the only QR code RomMix draws.
 *
 * Its own component and its own dependency, and nothing had ever rendered one.
 * It is also the only picture in RomMix that is computed rather than drawn —
 * every other one is an icon or something the server sent.
 */
describe('the way out to a browser that is not on the television', () => {
  test('the panel draws a code, and the address under it for anyone typing it', async () => {
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-action="buy-coffee"]')`, 'the general tab')
    await app.choose('[data-action="buy-coffee"]')
    await app.waitFor(`document.querySelector('.overlay .pair-qr svg')`, 'the QR code')

    // Modules, not an empty square: `qrcode-generator` emits the whole code as
    // one path, and a value it refused would leave an svg of exactly this size
    // with nothing drawn in it.
    assert.ok(
      (await app.read<number>(
        `document.querySelector('.overlay .pair-qr svg path')?.getAttribute('d')?.length ?? 0`
      )) > 0,
      'the code should have been drawn rather than left blank'
    )

    // And the address in words underneath, which is what the code says. A
    // gamescope session frequently has no browser to open into at all, so this
    // line is the fallback for the fallback.
    const printed = await app.read<string>(
      `[...document.querySelectorAll('.overlay .muted')].map((one) => one.textContent).find(
         (text) => text?.startsWith('https://')
       )`
    )
    assert.match(printed, /^https:\/\//)
  })

  test('and closing it leaves Settings where it was', async () => {
    await app.choose('[data-action="close-support"]')
    await app.waitFor(`!document.querySelector('.overlay')`, 'the panel to close')
    await app.waitFor(`document.querySelector('[data-screen="settings"]')`, 'the settings screen')
  })
})

describe('what RomMix says about its own version', () => {
  test('it names the version running and admits it has not looked', async () => {
    await app.goTo('settings')
    await app.waitFor(`document.querySelector('[data-tab="system"]')`, 'the settings tabs')
    await app.choose('[data-tab="system"]')
    await app.waitFor(`document.querySelector('[data-action="recheck-system"]')`, 'the system tab')

    // The version is the running process's own, carried over IPC — the panel
    // draws no other statement of what this copy is, and the one thing every
    // bug report needs is which version wrote it. The commit stands beside it
    // rather than instead of it, so the line is read for what it contains: a
    // version names the release a build came after, not the build.
    const status = await app.read<{
      current: string
      buildCommit: string | null
      checkedAt: string | null
    }>(`await window.rommix.updates.status()`)
    const shown = await app.read<string[]>(
      `[...document.querySelectorAll('.kv dd')].map((one) => one.textContent)`
    )
    assert.ok(
      shown.some((one) => (one ?? '').includes(status.current)),
      `the installed version was not among ${JSON.stringify(shown)}`
    )
    // Only where this copy was built from a checkout. The suite runs against a
    // bundle built here, so it normally is — but a build from a source tarball
    // has no commit to have been stamped with, and that is not a failure.
    if (status.buildCommit) {
      const commit = status.buildCommit
      assert.ok(
        shown.some((one) => (one ?? '').includes(commit)),
        `the build was not named among ${JSON.stringify(shown)}`
      )
    }

    // Never checked and checked-and-current are different answers, and the
    // harness turns automatic checks off — so this is the honest one.
    assert.equal(status.checkedAt, null, 'the harness should have left the checks off')
    assert.ok(
      shown.includes(en['update.notCheckedYet']),
      `it should have said it has not looked, and said ${JSON.stringify(shown)}`
    )
  })

  test('and which releases count is a setting it keeps', async () => {
    // The policy itself is left where the harness put it: anything but off
    // schedules a real check against GitHub, and the only server this suite is
    // allowed to talk to is the fake one. This toggle is the other half of the
    // same question and reschedules nothing while the policy is off.
    await app.choose('[data-setting="updatePrereleases"] [data-option="on"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).updatePrereleases === true`,
      'the choice to be kept'
    )
    await app.choose('[data-setting="updatePrereleases"] [data-option="off"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).updatePrereleases === false`,
      'and to go back'
    )
  })
})

/**
 * The three things the emulators screen does to an emulator rather than to a
 * platform: read its steps, install it, and move it up the order.
 *
 * `launch.test.ts` drives the other list on this screen — which emulator runs
 * one platform. This is the list above it, where the answer is about every
 * platform two emulators both cover.
 */
describe('the emulators themselves', () => {
  /**
   * The screen, freshly drawn, with the highlight back at the top of it.
   *
   * The list is several screenfuls and the walk is a walk: a scenario that
   * started wherever the one before it finished would be reaching the second
   * row from the bottom of the fourth. Going away and coming back is what
   * remounts the screen, since navigating to the route already showing keeps
   * everything it had.
   */
  const fromTheTop = async (): Promise<void> => {
    await app.goTo('home')
    await app.goTo('emulators')
    await app.waitFor(`document.querySelector('[data-emulator]')`, 'the emulator list')
  }

  /** The emulators as the screen has them, top to bottom. */
  const order = (): Promise<string[]> =>
    app.read<string[]>(
      `[...document.querySelectorAll('[data-emulator]')].map((one) => one.dataset.emulator)`
    )

  test('installing one opens a screen that asks how first', async () => {
    await fromTheTop()

    // RetroArch is declared more than one way and RomMix can install it only
    // from Flathub. Its AppImage cannot be downloaded, so it is offered as a
    // file to pick instead. The binary is how an install is *found* rather
    // than a way of installing anything — offered here it would be a row that
    // cannot do what it says.
    await app.choose('[data-emulator="retroarch"] [data-action="install-emulator"]')
    await app.waitFor(
      `document.querySelector('[data-screen="install-emulator"]')`,
      'the install screen'
    )
    assert.deepEqual(
      await app.read<string[]>(
        `[...document.querySelectorAll('.release__name')].map((one) => one.textContent)`
      ),
      ['Flatpak', 'AppImage on this machine'],
      'only Flathub and an AppImage already on the machine are things RomMix can do'
    )

    // Nothing has been run. The page is the confirmation as much as the choice
    // — on a pad the button under the cursor is one press away at all times,
    // and the next page installs software on the machine.
    await app.choose('[data-action="install-back"]')
    await app.waitFor(`document.querySelector('[data-screen="emulators"]')`, 'the way back')
  })

  test('and says so plainly for one RomMix has no route to at all', async () => {
    await fromTheTop()

    // EmuDeck installs itself from its own script, and an empty page would read
    // as a page that failed to load. The way out of this one is the address in
    // the sentence.
    await app.choose('[data-emulator="emudeck"] [data-action="install-emulator"]')
    await app.waitFor(
      `document.querySelector('[data-screen="install-emulator"]')`,
      'the install screen'
    )
    assert.equal(
      await app.read<number>(`document.querySelectorAll('.release').length`),
      0,
      'RomMix has no way to install EmuDeck'
    )
    await app.waitFor(`document.querySelector('.muted strong')`, 'where to get it instead')

    await app.choose('[data-action="install-done"]')
    await app.waitFor(`document.querySelector('[data-screen="emulators"]')`, 'the way back')
  })

  test('moving one up asks what it costs, and stays put when the answer is no', async () => {
    await fromTheTop()
    const found = await order()

    // The same question a platform handed to another emulator asks, from the
    // other list on the screen: moving one up makes it the emulator answering
    // for every platform both cover, which is a re-download of their games and
    // a reinstall of their BIOS.
    await app.choose(`[data-emulator="${found[1]}"] [data-action="move-up"]`)
    await app.waitFor(`document.querySelector('[data-action="emulator-keep"]')`, 'the question')
    await app.choose('[data-action="emulator-keep"]')
    await app.waitFor(`!document.querySelector('.overlay')`, 'the question to close')

    assert.deepEqual(await order(), found, 'cancelling should have moved nothing')
    const saved = await app.read<string[]>(
      `(await window.rommix.system.settings()).emulatorPriority`
    )
    assert.notEqual(saved[0], found[1], 'and should have written no order either')
  })

  test('and agreeing writes the whole order, not the one that moved', async () => {
    await fromTheTop()
    const found = await order()
    const moved = found[1]

    await app.choose(`[data-emulator="${moved}"] [data-action="move-up"]`)
    await app.waitFor(`document.querySelector('[data-action="emulator-change"]')`, 'the question')
    await app.choose('[data-action="emulator-change"]')

    await app.waitFor(
      `document.querySelector('[data-emulator]')?.dataset.emulator === ${JSON.stringify(moved)}`,
      'the emulator to be first on the screen'
    )
    // The list rather than the entry, because it is the list that answers for
    // every platform — see `orderedEmulators`, which reads it as a preference
    // order and falls back to the registry's own for anything not named.
    assert.deepEqual(
      await app.read<string[]>(`(await window.rommix.system.settings()).emulatorPriority`),
      [found[1], found[0], ...found.slice(2)]
    )

    // Put back, since that order decides which emulator answers for the
    // platforms in every scenario after this one.
    await app.choose(`[data-emulator="${moved}"] [data-action="move-down"]`)
    await app.waitFor(`document.querySelector('[data-action="emulator-change"]')`, 'the question')
    await app.choose('[data-action="emulator-change"]')
    await app.waitFor(
      `document.querySelector('[data-emulator]')?.dataset.emulator === ${JSON.stringify(found[0])}`,
      'the order it was found in'
    )
  })

  test('the steps one still needs are readable from its own row', async () => {
    await fromTheTop()

    // Eden asks for several things to be done inside it, and every one of them
    // makes RomMix look broken when it has not been: the download is there and
    // named, and Eden's own list is empty.
    await app.choose('[data-emulator="eden"] .group__header')
    await app.choose('[data-emulator="eden"] [data-action="setup-steps"]')
    await app.waitFor(`document.querySelector('.overlay .notice__list li')`, 'the steps')
    assert.ok(
      (await app.read<number>(`document.querySelectorAll('.overlay .notice__list li').length`)) > 0,
      'an emulator with setup notes should have listed them'
    )

    await app.choose('[data-action="close-setup"]')
    await app.waitFor(`!document.querySelector('.overlay')`, 'the steps to close')
  })

  test('one that keeps its own library can be pointed at where it really is', async () => {
    await fromTheTop()

    // The main reason anybody opens this screen. RetroDECK and EmuDeck each own
    // a tree that can sit anywhere — an SD card, a second disk — and RomMix
    // looks for it in the usual places and nowhere else; a library it cannot
    // find is one the user has to name. Offered whether or not the emulator was
    // detected, which is the state that most needs it.
    await app.choose('[data-emulator="retrodeck"] .group__header')
    await app.choose('[data-emulator="retrodeck"] [data-action="emulator-root"]')
    await app.waitFor(
      `document.querySelector('[data-emulator="retrodeck"] .field__input')`,
      'the folder box'
    )

    // The caret decides where typing lands, so the box is reached before a
    // letter is sent and left afterwards — while it holds the caret the
    // keyboard handler stands down. See `type` in the driver.
    await app.choose('[data-emulator="retrodeck"] .field__input')
    await app.waitFor(`document.activeElement?.tagName === 'INPUT'`, 'the caret in the box')
    await app.read(
      `document.activeElement.setSelectionRange(0, document.activeElement.value.length)`
    )
    await app.type('/tmp/rommix-a-library-elsewhere')
    await app.press('Escape')
    await app.waitFor(`document.activeElement?.tagName !== 'INPUT'`, 'the caret to come back')

    await app.choose('[data-emulator="retrodeck"] [data-action="emulator-root-save"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).emulatorRoots?.retrodeck ===
         '/tmp/rommix-a-library-elsewhere'`,
      'the folder to be kept'
    )

    // Emptied again, which is a request to go back to looking rather than a
    // request to look in a directory called "". A space rather than nothing at
    // all, because there is no way to type an empty string into a box — and it
    // is what the trim on the other side is for.
    await app.choose('[data-emulator="retrodeck"] [data-action="emulator-root"]')
    await app.choose('[data-emulator="retrodeck"] .field__input')
    await app.waitFor(`document.activeElement?.tagName === 'INPUT'`, 'the caret in the box again')
    await app.read(
      `document.activeElement.setSelectionRange(0, document.activeElement.value.length)`
    )
    await app.type(' ')
    await app.press('Escape')
    await app.waitFor(`document.activeElement?.tagName !== 'INPUT'`, 'the caret to come back')

    await app.choose('[data-emulator="retrodeck"] [data-action="emulator-root-save"]')
    await app.waitFor(
      `(await window.rommix.system.settings()).emulatorRoots?.retrodeck === undefined`,
      'the folder to be forgotten'
    )
  })

  test('and the button is off, not missing, for one that needs nothing', async () => {
    // Disabled rather than hidden on purpose: "there is nothing to set up" is
    // worth being able to read off the row, and a button that comes and goes
    // moves every row below it. Behind RetroArch's own lid, like the rest of
    // what a row can say.
    await app.choose('[data-emulator="retroarch"] .group__header')
    await app.waitFor(
      `document.querySelector('[data-emulator="retroarch"] [data-action="setup-steps"]')
         ?.dataset.disabled === 'true'`,
      'the steps button to be off for RetroArch'
    )
  })
})
