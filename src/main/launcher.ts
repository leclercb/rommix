import { spawn, type ChildProcess } from 'node:child_process'
import { emulatorById } from '@config/emulators'
import type { ResolvedInstall } from '@config/emulators'
import type { EmulatorState, LaunchResult, RommRom, SavePushPreview } from '@shared/types'
import { installCore, missingCore } from './cores.ts'
import { complaint, readExit, stageFor, type ExitReport } from './emulatorexit.ts'
import {
  execPrefix,
  killFlatpakApp,
  killProcessTree,
  signalProcessGroup,
  stopFlatpakApp
} from './host.ts'
import { fileSystemEnvironment } from './saveenv.ts'
import { realHome } from './xdg.ts'
import { log } from './log.ts'
import type { RommClient } from './romm/index.ts'
import type { SaveSync } from './saves.ts'
import { SYNC_TOLERANCE_MS } from './savefiles.ts'
import type { Store } from './store.ts'
import { t } from './i18n.ts'

/**
 * Launches a downloaded ROM and waits for it to exit.
 *
 * How to start a given emulator is the descriptor's business: this only
 * resolves the install into an argv prefix and hands it over. Everything
 * around the spawn — pulling saves down first, diffing the save directory
 * afterwards, reporting the session — is the same whichever emulator ran.
 */

interface LaunchOptions {
  rom: RommRom
  romPath: string
  system: string
  emulator: EmulatorState
  /** Which of the emulator's launch variants to use, when it offers several. */
  variant?: string
  /**
   * Told what the launch is doing while the emulator is not up yet.
   *
   * A callback rather than an event sent from here, because the launcher has no
   * window to send to; the caller that raised `running:state` is the one that can
   * put this on screen.
   */
  onStage?: (stage: string | null) => void
}

/**
 * Ask a running emulator to quit.
 *
 * A flatpak has to be stopped through flatpak: the process spawned here is only
 * a client of it, and a signal to that one reaches nothing.
 *
 * Anything else is asked through its process group, because the process spawned
 * here is usually not the emulator either. See `signalProcessGroup`.
 *
 * Shared by the two things that can have the screen: a game's session, and an
 * emulator started on its own from the Emulators page.
 */
function askToQuit(child: ChildProcess, install: ResolvedInstall | null): void {
  log.info('emulator', 'asking the emulator to quit', {
    pid: child.pid ?? null,
    install: install?.kind ?? null,
    ref: install?.ref ?? null
  })
  // No pid means the spawn never got off the ground, and there is no group.
  const ask = (): void => void (child.pid && signalProcessGroup(child.pid, 'SIGTERM'))
  if (install?.kind !== 'flatpak') return ask()

  void stopFlatpakApp(install.ref).then((stopped) => {
    // No instance was listed — the app is still starting, or it is not running
    // under flatpak's own bookkeeping. Its processes are in the group RomMix
    // spawned all the same, and a close button with one more thing to try beats
    // one that has quietly given up.
    if (!stopped) ask()
  })
}

/**
 * Close it now, whatever state it is in.
 *
 * `askToQuit` sends a request the emulator is free to handle — and free to sit
 * on, which some do: Eden raises its own confirmation dialog, and one opened
 * off-screen or hung never answers it. This is what is left for a direct
 * emulator that will not take the hint.
 *
 * The group, not the process that was spawned: an AppImage's runtime and a
 * launcher script both stand between RomMix and the emulator, and killing one
 * of those leaves the emulator exactly where it was, so the press appears to do
 * nothing. See `signalProcessGroup`.
 *
 * Anything the emulator had not written is lost, which is why nothing calls
 * this until the user has been told so and pressed again.
 *
 * Every way in is tried, rather than the first one that applies. Asking a
 * flatpak to quit falls back to signalling what RomMix spawned where flatpak
 * lists no instance, and the last resort must not have fewer ways to reach the
 * emulator than the polite press before it — least of all on a flatpak that
 * flatpak itself has lost track of, which is the case with nothing else left.
 *
 * The tree after the group for the same reason: the one thing a group does not
 * hold is a process that has called `setsid`, and a walk down from what was
 * spawned still finds that one as long as it is a descendant. The two miss
 * opposite things, and this is the press that cannot afford either.
 */
async function forceQuit(child: ChildProcess, install: ResolvedInstall | null): Promise<void> {
  log.warn('emulator', 'forcing the emulator to close', {
    pid: child.pid ?? null,
    install: install?.kind ?? null,
    ref: install?.ref ?? null
  })
  if (install?.kind === 'flatpak' && (await killFlatpakApp(install.ref))) return
  // No pid means the spawn itself never got off the ground, and there is
  // nothing running to signal.
  if (!child.pid) return
  signalProcessGroup(child.pid, 'SIGKILL')
  await killProcessTree(child.pid)
}

/**
 * How long an emulator started on its own gets to prove it is running.
 *
 * Shorter than `STARTUP_MS`, because nothing is riding on the answer: this is
 * the Run button in Settings, and the user is watching it. A launch has save
 * files to account for and can afford to be careful; this only has to decide
 * whether to say "started" or to repeat what the emulator complained about.
 */
const OPEN_SETTLE_MS = 2500

/**
 * How long a quit waits for the session in progress to be accounted for.
 *
 * Long enough for the emulator to go down and for the push that follows it to
 * reach a server on a home network; short enough that a quit still feels like
 * one when the emulator ignores being closed. See `Launcher.shutdown`.
 */
const SHUTDOWN_GRACE_MS = 8000

/**
 * How long a quit waits again once it has stopped asking and forced the issue.
 *
 * Short, because what it is waiting on is a process that has had a signal it
 * cannot decline and the accounting that follows it — not an emulator making up
 * its mind. Long enough for the push already under way to finish, rather than
 * nothing at all. See `Launcher.shutdown`.
 */
const FORCE_SETTLE_MS = 2000

/**
 * How much of an emulator's output is kept for the failure report.
 *
 * The tail rather than all of it: emulators are chatty — RetroArch logs its
 * whole run — and what a report needs is the last thing it said before it went.
 */
const OUTPUT_TAIL_BYTES = 8000

/**
 * Watch both of a process's streams, and hand back what they have said.
 *
 * Both, because which one carries the reason is not something the emulator
 * agrees with us about: RetroArch logs its whole run — including the `[ERROR]`
 * line naming the fatal problem — to stdout, and reading stderr alone means
 * watching it die and reporting nothing.
 */
function watchOutput(child: ChildProcess): () => string {
  let output = ''
  const collect = (chunk: Buffer): void => {
    output = (output + chunk.toString()).slice(-OUTPUT_TAIL_BYTES)
  }
  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)
  return () => output
}

export class Launcher {
  /**
   * An emulator started on its own and still up, so the overlay in front of it
   * has something to close. Null while nothing was opened that way.
   *
   * Separate from `current`: that is a session, with saves to account for and a
   * game to report. This is a program someone opened to change a setting in.
   */
  /** The disk, as a descriptor reads it while building an argv. */
  private readonly env = fileSystemEnvironment()

  private opened: { name: string; kill: () => void; forceKill: () => void } | null = null

  /**
   * The session in progress, so a second launch can be refused.
   *
   * Claimed for the whole of `launch`, not just the spawn: a session starts by
   * pulling saves down over the network, and leaving the slot free until the
   * process exists would let a second launch run that pull concurrently and
   * open the same save files. `kill` starts as a request to abandon the session
   * before the emulator is spawned, and becomes a signal to it afterwards.
   */
  private current: {
    romId: number
    kill: () => void
    /** Close it outright. Null until there is a process to send it to. */
    forceKill: (() => void) | null
    stopped: boolean
    /** Resolves when `launch` has finished accounting for this session. */
    settled: Promise<void>
    finish: () => void
  } | null = null

  /**
   * The game being played right now, or null.
   *
   * For anything that must not touch a save file while an emulator has it
   * open — the catch-up drain is the one that does. Read rather than the
   * session itself, so nothing outside this class can act on the handles in
   * it.
   */
  get playing(): number | null {
    return this.current?.romId ?? null
  }

  constructor(
    private readonly store: Store,
    private readonly client: RommClient,
    private readonly saveSync: SaveSync
  ) {}

  /** Build the argv for an emulator, or null when it cannot run this system. */
  buildCommand(options: LaunchOptions): string[] | null {
    const { emulator, system, romPath, variant } = options
    const descriptor = emulatorById(emulator.id)
    if (!descriptor || !emulator.install) return null
    return descriptor.launch({
      exec: execPrefix(emulator.install, descriptor.env),
      installRef: emulator.install.ref,
      system,
      romPath,
      variant,
      paths: emulator.paths,
      installDir: emulator.install.location ?? null,
      env: this.env
    })
  }

  /**
   * Sync saves down, run the game, wait for exit, then sync saves back up.
   *
   * The whole thing resolves only once the emulator has quit, which is what
   * lets us diff the save directory by modification time.
   */
  async launch(options: LaunchOptions): Promise<LaunchResult> {
    const { rom, emulator, system, romPath, variant } = options
    // Everything save sync needs to ask the descriptor where this game's data
    // lives — including which variant is running, since that is what decides
    // the answer for a frontend that offers several.
    const target = { rom, emulator, system, romPath, variant }

    const failure = (error: string, command = ''): LaunchResult => {
      log.warn('launch', 'launch failed', { romId: rom.id, emulator: emulator.id, error, command })
      return {
        ok: false,
        emulator: emulator.id,
        command,
        error,
        uploadedSaves: 0,
        uploadedStates: 0,
        branchedSaves: 0,
        pendingPush: null,
        playSeconds: 0
      }
    }

    if (this.current) return failure(t('launch.alreadyRunning'))

    const argv = this.buildCommand(options)
    if (!argv) {
      return failure(t('launch.cannotRunSystem', { emulator: emulator.name, system }))
    }
    const command = argv.join(' ')
    // The exact argv, because "it did nothing" is almost always a question
    // about what was actually run, and this is the answer to it.
    log.info('launch', 'starting', {
      romId: rom.id,
      name: rom.name ?? rom.fs_name,
      system,
      emulator: emulator.id,
      install: emulator.install?.kind ?? null,
      installRef: emulator.install?.ref ?? null,
      variant: variant ?? null,
      romPath,
      command
    })

    // Claimed before the first await, so a second launch is refused for the
    // whole session rather than only once the emulator is up. Until there is a
    // process, stopping can only be recorded as an intention.
    let finish = (): void => {}
    const settled = new Promise<void>((resolve) => {
      finish = resolve
    })
    /**
     * What Stop reaches before there is a process to signal.
     *
     * The work ahead of the spawn is not instant — a missing libretro core is
     * fetched here, which on a slow link or against a server that accepts the
     * connection and then says nothing is indefinite. Recording the intention is
     * not enough on its own: nothing reads it until the download returns, so the
     * overlay's Stop and Force would both sit there doing nothing, no other game
     * could be launched, and RomMix could not be quit cleanly either.
     */
    const beforeSpawn = new AbortController()
    const session = {
      romId: rom.id,
      kill: (): void => {
        session.stopped = true
        beforeSpawn.abort()
      },
      // Replaced with the real thing once there is a process. Until then forcing
      // is giving up the work ahead of the spawn, which is the same as asking:
      // a force press that quietly does nothing is the worst answer available.
      forceKill: (): void => {
        session.stopped = true
        beforeSpawn.abort()
      },
      stopped: false,
      settled,
      finish
    }
    this.current = session

    /** Whether RomM has been told this game is up, and so has to be untold. */
    let markedPlaying = false

    try {
      /**
       * Install the core the emulator is about to be told to load.
       *
       * Before the save pull rather than after, because a launch that cannot
       * happen should not have moved the save files first — and this is the one
       * step that fails outright: an emulator handed a core that is not there
       * dies before it opens a window, which is not a state worth reaching on
       * purpose.
       */
      try {
        const core = await missingCore(emulator, system, variant)
        if (core) {
          options.onStage?.(t('launch.installingCore', { core: core.name }))
          await installCore(
            core,
            (progress) => options.onStage?.(stageFor(progress)),
            beforeSpawn.signal
          )
        }
      } catch (cause) {
        // Giving the download up is the user's own press rather than a failure of
        // the emulator, and an abort arrives here wearing the runtime's wording.
        if (session.stopped) return failure(t('launch.stoppedBeforeStart'), command)
        return failure((cause as Error).message, command)
      } finally {
        options.onStage?.(null)
      }

      if (session.stopped) return failure(t('launch.stoppedBeforeStart'), command)

      // Pull remote saves before the emulator opens them. A failure here is
      // reported but does not block play — the local save is still valid.
      let pullError: string | null = null
      try {
        const pulled = await this.saveSync.pull(target)
        log.info('launch', 'saves pulled before start', { romId: rom.id, ...pulled })
      } catch (cause) {
        pullError = (cause as Error).message
        log.error('launch', 'save pull failed, starting anyway', cause, { romId: rom.id })
      }

      // Stopped while the saves were coming down: there is no process to
      // signal, so the request has to be honoured here instead.
      if (session.stopped) return failure(t('launch.stoppedBeforeStart'), command)

      const startedAt = new Date()
      /**
       * Anything the emulator writes after this instant is part of this
       * session.
       *
       * The slack is `SYNC_TOLERANCE_MS`, imported rather than restated so the
       * two cannot drift apart: it is the same filesystem granularity both are
       * about. A handheld's SD card is FAT32 or exFAT, which records mtimes to
       * the nearest two seconds and rounds *down* — so a save written a
       * fraction of a second after the launch is stamped before it, and with
       * less slack than that falls outside both the push and the dialog that
       * would have offered it.
       */
      const since = startedAt.getTime() - SYNC_TOLERANCE_MS

      // What RomM answers with when asked what is being played, for as long as
      // it is. Raised here rather than when the launch was asked for, so that a
      // session nobody got to start — a core that would not install, a stop
      // pressed while the saves came down — never shows up there at all.
      markedPlaying = await this.tellRomm('now playing', () =>
        this.client.setNowPlaying(rom.id, true)
      )

      // Asked again after it, because it is an await against a server: until
      // `run` repoints `session.kill` at a real process, a stop pressed in here
      // sets a flag against a kill that does nothing, and the game starts after
      // it was cancelled.
      if (session.stopped) return failure(t('launch.stoppedBeforeStart'), command)

      const exit = await this.run(argv, session, emulator.install, emulatorById(emulator.id)?.env)
      const playSeconds = Math.round((Date.now() - startedAt.getTime()) / 1000)

      // Nothing returns early on a bad exit, however it is classified. The push
      // below only sends what was written after `since`, so an emulator that
      // truly never started has nothing to send and loses nothing by being
      // asked — whereas a session misjudged as a failed start would have its
      // saves abandoned unsent. Getting the classification wrong should cost a
      // wrong message, not a lost save.
      let uploadedSaves = 0
      let uploadedStates = 0
      let branchedSaves = 0
      let pushError: string | null = null
      /**
       * What the session wrote, when the user has asked to see it first.
       *
       * The upload is not started here in that case. It cannot be: the answer
       * comes from a window this process is not allowed to block on, and a
       * dialog raised from the main process that nobody is there to answer
       * would hold the session open indefinitely. So the list travels back with
       * the launch result — the renderer is already awaiting it, which puts the
       * question on screen at the moment the emulator closes — and the
       * confirmed files are sent by `saves:pushSelected`.
       *
       * Nothing is lost by declining: the files stay where the emulator wrote
       * them, and Push saves sends everything on disk whenever it is pressed.
       */
      let pendingPush: SavePushPreview | null = null

      if (this.store.settings.syncSavesUp && this.store.settings.confirmSavePush) {
        try {
          pendingPush = await this.saveSync.previewPush(target, since)
          log.info('launch', 'session saves awaiting confirmation', {
            romId: rom.id,
            files: pendingPush.files.length
          })
        } catch (cause) {
          // Reported as a sync warning, the same as a failed upload: the files
          // are still on disk, but nobody has been told they are unsent.
          pushError = (cause as Error).message
          this.rememberUnsent(rom.id, since)
          log.error('launch', 'could not list what the session wrote', cause, { romId: rom.id })
        }
      } else {
        try {
          const pushed = await this.saveSync.push(target, since)
          uploadedSaves = pushed.saves
          uploadedStates = pushed.states
          branchedSaves = pushed.branched
          log.info('launch', 'session saves pushed', {
            romId: rom.id,
            saves: uploadedSaves,
            states: uploadedStates,
            failed: pushed.failed,
            branched: pushed.branched
          })
          /**
           * Files the server would not take, which is not an exception.
           *
           * `uploadAssets` carries on past one that fails, so an unreachable
           * server produces a push that *resolves* having sent nothing — and
           * without this the one case the whole thing exists for, a session
           * played out of range, would be recorded nowhere at all.
           */
          if (pushed.failed > 0) {
            pushError = t('error.savesNotSent', { count: pushed.failed })
            this.rememberUnsent(rom.id, since)
          } else if (pushed.branched > 0) {
            pushError = t('saves.branched')
          }
        } catch (cause) {
          pushError = (cause as Error).message
          this.rememberUnsent(rom.id, since)
          log.error('launch', 'save push failed; the files are still on disk', cause, {
            romId: rom.id
          })
        }
      }

      // Not for a launch that never became a session: a zero-second entry in
      // the play history is noise about something that did not happen.
      if (!exit.startupError) {
        await this.tellRomm('play session', () =>
          this.client.reportPlaySession(rom.id, startedAt, playSeconds)
        )
      }

      log.info('launch', exit.startupError ? 'launch did not become a session' : 'session ended', {
        romId: rom.id,
        emulator: emulator.id,
        playSeconds,
        uploadedSaves,
        uploadedStates,
        startupError: exit.startupError,
        warning: exit.warning,
        pullError,
        pushError
      })

      // The emulator's own complaint and the sync's are separate subjects, so
      // they are said separately rather than run together under one heading
      // that would only fit one of them.
      const syncWarnings = [pullError, pushError].filter(Boolean)
      const notes = [
        exit.warning,
        syncWarnings.length ? t('launch.syncWarning', { details: syncWarnings.join('; ') }) : null
      ].filter(Boolean)

      return {
        ok: exit.startupError == null,
        emulator: emulator.id,
        command,
        // The startup failure is the headline when there is one; the warnings
        // follow it rather than replacing it.
        error: [exit.startupError, ...notes].filter(Boolean).join(' ') || null,
        uploadedSaves,
        uploadedStates,
        branchedSaves,
        pendingPush: pendingPush && pendingPush.files.length > 0 ? pendingPush : null,
        playSeconds
      }
    } finally {
      // Lowered after the session was reported and never before: RomM raises
      // this flag itself when it takes a play session, so an earlier clear
      // would be undone by the very call that says the session is over.
      if (markedPlaying) {
        await this.tellRomm('now playing', () => this.client.setNowPlaying(rom.id, false))
      }
      // Released only once the saves are back on the server, not when the
      // emulator exits: until then the session still owns the save files.
      this.current = null
      session.finish()
    }
  }

  /**
   * Note that this session's saves are still on this disk and not on RomM.
   *
   * Written on any failed push, not only one that names an unreachable server:
   * the reason is guesswork from here, and the drain that reads this is the
   * thing that can actually check. It takes the preview again when there is a
   * server, sends what is safe, and clears the record the moment there is
   * nothing left waiting — so a note written for the wrong reason costs one
   * listing and then goes.
   *
   * Nothing is written when the automatic push is switched off, because there
   * is then no push to fail: `SaveSync.push` returns before it asks anything.
   */
  private rememberUnsent(romId: number, since: number): void {
    this.store.noteUnsentSaves({ romId, since })
    log.info('saves', 'this session’s saves are waiting for a server', { romId, since })
  }

  /**
   * Tell RomM something about the session, where nothing depends on it hearing.
   *
   * What is playing and how long it was played for are both worth recording and
   * neither is worth a failed launch: a handheld away from the network can
   * still start a game that is on its own disk, and a session that ended cannot
   * be un-ended because the server did not pick up. Reported as false so the
   * flag RomM was never given is not lowered afterwards either.
   */
  private async tellRomm(what: string, tell: () => Promise<void>): Promise<boolean> {
    try {
      await tell()
      return true
    } catch (cause) {
      log.warn('launch', 'RomM could not be told about the session', {
        what,
        reason: (cause as Error).message
      })
      return false
    }
  }

  /**
   * Spawn and await the process, and say how it ended. The session's `kill` is
   * repointed at the process, so `stop` signals it from here on; clearing the
   * session is `launch`'s job.
   */
  private run(
    argv: string[],
    session: { kill: () => void; forceKill: (() => void) | null },
    install: ResolvedInstall | null,
    env: Readonly<Record<string, string>> = {}
  ): Promise<ExitReport> {
    return new Promise((resolvePromise) => {
      const [cmd, ...args] = argv
      const child = spawn(cmd, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        // The session the emulator is closed through: `detached` is `setsid`,
        // which makes the spawned process lead a new group, and everything it
        // goes on to start joins that group. Without it the emulator sits in
        // RomMix's group, where the only thing that could be signalled without
        // signalling RomMix too is the one process that turns out not to be the
        // emulator. See `askToQuit`.
        //
        // Not `unref`ed, unlike the one in `runEmulator`: this is a session, and
        // RomMix waits on it.
        detached: true,
        env: { ...process.env, ...env }
      })

      const tail = watchOutput(child)

      log.info('emulator', 'process spawned', { pid: child.pid ?? null, command: argv.join(' ') })

      const startedAt = Date.now()
      let signalled = false
      session.kill = () => {
        signalled = true
        askToQuit(child, install)
      }
      session.forceKill = () => {
        // Marked as signalled here too, not only in `kill`. A flatpak's force
        // path signals the sandbox rather than this child, so the child exits
        // with an ordinary non-zero code and no signal of its own — which
        // `readExit` would otherwise read as a crash, report as "quit
        // immediately", and skip the play session for.
        signalled = true
        void forceQuit(child, install)
      }

      child.on('error', (err) => {
        log.error('emulator', 'the process could not be started', err, { command: argv.join(' ') })
        resolvePromise({
          startupError: t('launch.couldNotStartEmulator', { reason: err.message }),
          warning: null
        })
      })

      child.on('close', (code, signal) => {
        // Nothing to signal any more. The pid is the kernel's to reuse from here,
        // and the save push that follows keeps the overlay up for seconds on a
        // slow link — long enough for a Stop press to arrive and be aimed at a
        // process group that is no longer this game's.
        session.kill = () => {}
        session.forceKill = () => {}

        const ranMs = Date.now() - startedAt
        // The exit itself, before any of it is interpreted: the code and the
        // signal are what an emulator's own bug tracker asks for, and the
        // reading below deliberately discards most of that distinction.
        const exit = { pid: child.pid ?? null, code, signal, ms: ranMs, signalled }
        const output = tail()
        const { kind, report, detail } = readExit({ code, signal, signalled, ranMs, output })

        if (kind === 'asked') log.info('emulator', 'exited after being asked to stop', exit)
        else if (kind === 'clean') log.info('emulator', 'exited cleanly', exit)
        else if (kind === 'complained') {
          log.warn('emulator', 'exited non-zero after a real session', { ...exit, flagged: detail })
        } else {
          // The one case where the emulator's own output is worth keeping in
          // full: nothing was shown on screen, so this is the only account of
          // why. Trimmed to the tail, which is where a program that is about to
          // die says so.
          log.error('emulator', 'quit immediately — treated as a crash', undefined, {
            ...exit,
            detail,
            output: output.slice(-2000)
          })
        }
        return resolvePromise(report)
      })
    })
  }

  /**
   * Ask whatever has the screen to quit.
   *
   * A game's session first: it is the one with something at stake, and an
   * emulator opened on its own cannot be running at the same time as a launch
   * — `launch` refuses a second one, and the Run button is on a screen that a
   * running game covers.
   */
  stop(force = false): void {
    if (this.current) {
      log.info('launch', force ? 'forcing the running game closed' : 'stopping the running game', {
        romId: this.current.romId
      })
      // A session that has not spawned anything yet has nothing to signal, and
      // a force press that quietly does nothing is the worst answer available:
      // abandoning the session is what closing means while a core is still
      // downloading. See the session set up in `launch`.
      if (force && this.current.forceKill) this.current.forceKill()
      else this.current.kill()
      return
    }
    if (this.opened) {
      log.info('launch', force ? 'forcing the emulator closed' : 'closing the emulator', {
        name: this.opened.name
      })
      if (force) this.opened.forceKill()
      else this.opened.kill()
      return
    }
    log.debug('launch', 'stop asked for with nothing running')
  }

  /**
   * Close whatever is up, and wait for the session to be accounted for.
   *
   * What RomMix quitting has to do before the process goes. The launch child
   * is `detached`, so nothing about closing RomMix reaches it and it outlives
   * the application that started it — with `launch`'s `finally` never running,
   * which means RomM is never told the game stopped (and nothing on the server
   * ever lowers that flag by itself) and the session's saves are neither
   * pushed nor written down as unsent, so the catch-up has no record to act
   * on.
   *
   * Asked before it is forced, which is the whole point of the wait. A libretro
   * core writes its `.srm` out as it closes, so killing the emulator outright
   * loses the session that is about to be pushed — and then sends the
   * pre-session file up as this device's newest copy, which is exactly why
   * `stopFlatpakApp` will not reach for `flatpak kill`.
   *
   * Bounded at both stages, because an emulator that ignores being asked must
   * not be able to hold a quit open: past the deadline it is forced, and past the
   * second one the process goes anyway. The force kill is what `RunningOverlay`
   * offers a person, used here without asking — the alternative is a window that
   * will not close.
   *
   * An emulator opened on its own is left alone. It is deliberately `unref`ed and
   * has no session to account for, so quitting RomMix does not take it with it —
   * which is what the Run button beside it promises.
   */
  async shutdown(timeoutMs = SHUTDOWN_GRACE_MS): Promise<void> {
    const session = this.current
    if (!session) return

    /** Whether the session accounted for itself inside `ms`. */
    const settledWithin = (ms: number): Promise<boolean> =>
      Promise.race([
        session.settled.then(
          () => true,
          () => true
        ),
        new Promise<boolean>((resolve) => {
          // Nothing else keeps the loop alive for this: the quit is already under
          // way, and a timer that outlives the wait is a wait a process with
          // nothing left to do would sit through.
          const timer = setTimeout(() => resolve(false), ms)
          timer.unref()
        })
      ])

    this.stop(false)
    if (await settledWithin(timeoutMs)) return

    log.warn('launch', 'the session did not close when asked; forcing it', {
      romId: session.romId
    })
    this.stop(true)
    if (await settledWithin(FORCE_SETTLE_MS)) return
    log.warn('launch', 'the session did not settle after being forced; quitting anyway', {
      romId: session.romId
    })
  }

  /**
   * Start an emulator with no game, from the button beside it in Settings.
   *
   * Detached, unlike a launch: this is for the setup work that only the
   * emulator itself can do — running RetroDECK once so it creates its folders,
   * adding a ROM directory in Eden, installing cores in RetroArch — and RomMix
   * has no business syncing saves or claiming a game is running while that
   * happens. `unref` means quitting RomMix does not take the emulator with it.
   *
   * It is not, however, unwatched. An `error` listener fires only when the
   * process could not be created at all, so an emulator that starts and
   * immediately dies would say nothing while Settings reports it started over
   * a window that never appeared. Anything that fails inside `OPEN_SETTLE_MS`
   * is therefore reported, using the emulator's own words; the process is
   * released as soon as it has survived that long.
   */
  async runEmulator(emulator: EmulatorState, onExit?: () => void): Promise<string> {
    const descriptor = emulatorById(emulator.id)
    if (!descriptor || !emulator.install) {
      throw new Error(t('error.emulatorNotInstalled', { name: emulator.name }))
    }

    const prefix = execPrefix(emulator.install, descriptor.env)
    const argv = descriptor.open
      ? descriptor.open({ exec: prefix, installRef: emulator.install.ref, home: realHome() })
      : prefix
    const command = argv.join(' ')
    log.info('emulator', 'starting on its own, with no game', { emulator: emulator.id, command })

    const [cmd, ...args] = argv
    const child = spawn(cmd, args, {
      // Piped rather than ignored: the two lines saying why it died are the
      // whole point of watching, and they go to these streams.
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
      env: { ...process.env, ...(descriptor.env ?? {}) }
    })

    const tail = watchOutput(child)

    return new Promise<string>((resolvePromise, rejectPromise) => {
      // Cleared by whichever of the three outcomes happens first, so a settled
      // promise cannot be settled again by a later one.
      let settled = false
      const settle = (finish: () => void): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        finish()
      }

      const timer = setTimeout(
        () =>
          settle(() => {
            // Still up, so it is the emulator's window now, and `unref` stops
            // it holding RomMix open.
            //
            // The output goes on being read, though, and deliberately: an
            // emulator's stdout is a pipe with a 64KB kernel buffer, and a
            // reader that walks away leaves the emulator blocking on a write
            // partway through a session. `collect` keeps only the tail, so
            // draining it for hours costs nothing.
            child.unref()

            // Kept, now that it has the screen: it is not a session — there is
            // no game and nothing to sync — but it is the thing in front of
            // RomMix, and the overlay that says so needs a way to close it.
            // `unref` above still stands, so quitting RomMix leaves it running.
            const opened = {
              name: emulator.name,
              kill: () => askToQuit(child, emulator.install),
              forceKill: () => void forceQuit(child, emulator.install)
            }
            this.opened = opened
            child.on('close', () => {
              // Only if it is still the one in front: opening a second
              // emulator replaces this entry, and the first one exiting must
              // not clear the second's.
              if (this.opened === opened) this.opened = null
              onExit?.()
            })
            resolvePromise(command)
          }),
        OPEN_SETTLE_MS
      )

      child.on('error', (err) =>
        settle(() => {
          log.error('emulator', 'could not be started on its own', err, {
            emulator: emulator.id,
            command
          })
          rejectPromise(
            new Error(t('launch.couldNotStartNamed', { name: emulator.name, reason: err.message }))
          )
        })
      )

      child.on('close', (code, signal) =>
        settle(() => {
          // The same reading as a launch that quit immediately: whatever it
          // flagged, or failing that the last thing it said. An emulator that
          // exits this fast showed the user nothing, whatever its exit code —
          // RetroDECK reports its own success rather than the game's.
          const detail = complaint(tail())
          log.error('emulator', 'quit immediately when started on its own', undefined, {
            emulator: emulator.id,
            command,
            code,
            signal,
            detail,
            output: tail().slice(-2000)
          })
          rejectPromise(
            new Error(
              detail
                ? t('launch.emulatorQuitDetail', { name: emulator.name, detail })
                : t('launch.emulatorQuitCode', { name: emulator.name, code: code ?? 0 })
            )
          )
        })
      )
    })
  }
}
