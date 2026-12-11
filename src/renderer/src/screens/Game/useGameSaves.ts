import { useCallback, useEffect, useRef, useState } from 'react'
import type { SaveProgress } from '@shared/api'
import type { SaveAsset, SaveDeleteScope, SavePushPreview } from '@shared/types'
import { useApp, useI18n } from '../../state'
import { deleteScopeLabel } from './tabs'

/** How this game is named and pictured in a toast. */
type Subject = () => { title: string; coverPath: string | null }

/**
 * This game's saves, and the four things the game screen does to them: pull,
 * push, push a confirmed selection, delete one end.
 *
 * A hook rather than more of the screen because these are one subject with one
 * invariant: every one of them changes what is on the two sides, so every one
 * of them has to reload the list afterwards — and a screen that also downloads,
 * launches and uninstalls is where that rule goes missing from.
 *
 * `busy` is the hook's own: the screen ORs it into the flag that greys the
 * buttons out, so a push in progress disables Play exactly as it did when both
 * were one flag.
 */
export function useGameSaves(
  romId: number,
  subject: Subject
): {
  assets: SaveAsset[] | null
  /** True while this game has saves RomM has not been given. See `drain`. */
  waiting: boolean
  reload: () => Promise<void>
  busy: boolean
  /** The transfer running now, for the panel that reports it. Null when idle. */
  progress: SaveProgress | null
  syncSaves: (direction: 'pull' | 'push') => Promise<void>
  /**
   * `alwaysAsk` for the files a session left behind: those are the ones the
   * automatic pass would not send unasked, so sending them silently on a press
   * would answer the question the press was about.
   */
  beginPush: (alwaysAsk?: boolean) => Promise<void>
  sendPush: (preview: SavePushPreview, stopAsking?: boolean) => Promise<void>
  /**
   * True once a push has been kept as a branch, because another device saved
   * first, and until it is answered — by `keepMine` or by pulling the other
   * device's save, which is what the pull button already does.
   */
  branched: boolean
  /** Push this device's saves again, on top of the one another device made. */
  keepMine: () => Promise<void>
  /** Record a branch left by a push this hook did not make — a launch's. */
  noteBranched: () => void
  deleteAsset: (asset: SaveAsset, scope: SaveDeleteScope) => Promise<void>
  /**
   * The push waiting on an answer — from the button, or handed back by a launch
   * that held the session's files instead of uploading them. Both ask the same
   * question about the same kind of list, so both use this.
   */
  confirmingPush: SavePushPreview | null
  setConfirmingPush: (preview: SavePushPreview | null) => void
  /** The row whose delete was asked for, awaiting which end and an answer. */
  deleting: SaveAsset | null
  setDeleting: (asset: SaveAsset | null) => void
} {
  const { t } = useI18n()
  const { notify, offline, settings, saveSettings, unsentSaves } = useApp()
  // Read rather than asked for: the main process pushes this list whenever it
  // changes, so a push made here updates it without this hook refetching.
  const waiting = unsentSaves.some((game) => game.romId === romId)
  const [assets, setAssets] = useState<SaveAsset[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<SaveProgress | null>(null)
  const [confirmingPush, setConfirmingPush] = useState<SavePushPreview | null>(null)
  const [deleting, setDeleting] = useState<SaveAsset | null>(null)
  const [branched, setBranched] = useState(false)

  /**
   * This game's saves on both sides, refetched after every pull or push so the
   * list is never one action out of date.
   */
  /** Which listing this is, so a slower earlier one cannot land last. */
  const run = useRef(0)
  const reload = useCallback(async (): Promise<void> => {
    // Asked either way: the list falls back to the end that is on this disk,
    // with each row marked as uncompared rather than as absent from the server.
    // See `SaveSync.remoteEnds`. Not before the first connection answer, only
    // because there is no reason to ask twice. See `AppState.offline`.
    if (offline === null) return
    const mine = (run.current += 1)
    // Null rather than an empty list where the call failed. The two are read
    // differently on purpose: the Saves tab draws `saves.empty` — "no saves for
    // this game, here or on RomM" — for an empty array and then advises playing
    // it, which is how a stale local save gets pushed over a good remote one.
    const listed = await window.rommix.saves.list(romId).catch(() => null)
    // The same guard the paging hooks have. Two games opened in quick
    // succession, and this list decides what every save button acts on.
    if (run.current === mine) setAssets(listed)
  }, [romId, offline])

  useEffect(() => {
    setAssets(null)
    setBranched(false)
    void reload()
  }, [reload])

  /**
   * How the transfer in flight is getting on.
   *
   * Filtered by game rather than trusted: the main process broadcasts to every
   * window, and a push started from one game's page must not draw a bar on
   * another's. Each run clears it when it ends, so what is left is only ever
   * the one this screen asked for.
   *
   * Cleared as the screen moves too, because the screen is one component for
   * every game it shows: a transfer left running while its versions list is
   * used to open another dump would otherwise go on drawing its bar there.
   */
  useEffect(() => {
    setProgress(null)
    return window.rommix.saves.onProgress((next) => {
      if (next.romId === romId) setProgress(next)
    })
  }, [romId])

  /**
   * Move saves by hand, in either direction.
   *
   * The automatic sync happens around a launch, which leaves two real gaps
   * this fills: a save made on another device is not wanted *now* unless the
   * game is about to be played here, and a save made before RomMix was
   * installed is never picked up at all, because the post-session push only
   * looks at what the session wrote.
   */
  const syncSaves = async (direction: 'pull' | 'push'): Promise<void> => {
    setBusy(true)
    try {
      const result =
        direction === 'pull'
          ? await window.rommix.saves.pull(romId)
          : await window.rommix.saves.push(romId)
      const to = subject()

      if (result.skippedReason) {
        notify(result.skippedReason, 'warn', to)
      } else if (result.failed > 0) {
        /**
         * Files one end would not give up or the other would not take.
         *
         * Said before the counts below, because those cannot say it: a run
         * where every file failed moves nothing, and "nothing was sent" or
         * "nothing newer on RomM" reads as "there was nothing to do" — the
         * opposite of what happened. The file names and the reason are in the
         * log; the count is what fits in a notification. See
         * `SaveSyncResult.failed`.
         */
        notify(
          t(direction === 'pull' ? 'error.savesNotFetched' : 'error.savesNotSent', {
            count: result.failed
          }),
          'warn',
          to
        )
      } else if (result.branched) {
        setBranched(true)
        notify(t('saves.branched'), 'warn', to)
      } else {
        if (direction === 'pull') setBranched(false)
        const moved = result.saves + result.states
        notify(
          moved === 0
            ? direction === 'pull'
              ? t('saves.nothingNewer')
              : t('saves.noLocalSaves')
            : direction === 'pull'
              ? t('saves.pulled', { count: moved })
              : t('saves.pushed', { count: moved }),
          'ok',
          to
        )
      }
      await reload()
    } catch {
      // Reported centrally.
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  /**
   * The Push saves button, which may have a question in front of it.
   *
   * The preview is fetched only when the setting is on, so the default path is
   * the single call it has always been. A preview with nothing in it never
   * becomes a dialog: there is no decision to take, and a message saying why
   * is more use than an empty list.
   */
  const beginPush = async (alwaysAsk = false): Promise<void> => {
    if (!alwaysAsk && settings?.confirmSavePush !== true) {
      await syncSaves('push')
      return
    }

    setBusy(true)
    try {
      const preview = await window.rommix.saves.pushPreview(romId)
      // Everything on disk is already on RomM — the push equivalent of a pull
      // that finds nothing newer, and not a warning: the saves exist, they have
      // simply all been sent.
      if (preview.files.length === 0 && preview.inSync > 0) {
        notify(t('saves.allInSync'), 'ok', subject())
        return
      }
      if (preview.files.length === 0) {
        notify(preview.skippedReason ?? t('saves.noLocalSaves'), 'warn', subject())
        return
      }
      setConfirmingPush(preview)
    } catch {
      // Reported centrally.
    } finally {
      setBusy(false)
    }
  }

  /**
   * Send the approved files, and only those.
   *
   * By path rather than by "push everything again": the list was read and
   * agreed to, and a second scan could have picked up a file written while the
   * dialog was open — which would be an upload nobody was shown.
   */
  const sendPush = async (preview: SavePushPreview, stopAsking = false): Promise<void> => {
    setConfirmingPush(null)
    setBusy(true)
    try {
      // Before the push, and said out loud: the answer is about every future
      // session, not about this upload, so a push that fails must not take the
      // setting down with it, and a toggle that flips in Settings with nothing
      // on screen reads as a button that did something else.
      if (stopAsking) {
        await saveSettings({ confirmSavePush: false })
        notify(t('saves.noAskAgain'))
      }
      const result = await window.rommix.saves.pushSelected(
        romId,
        preview.files.map((file) => file.path)
      )
      const moved = result.saves + result.states
      if (result.branched) setBranched(true)
      // The same order as above: a refusal outranks the count, which cannot
      // describe it.
      const wrong =
        result.skippedReason ??
        (result.failed > 0
          ? t('error.savesNotSent', { count: result.failed })
          : result.branched
            ? t('saves.branched')
            : null)
      notify(
        wrong ?? (moved === 0 ? t('saves.nothingSent') : t('saves.pushed', { count: moved })),
        wrong || moved === 0 ? 'warn' : 'ok',
        subject()
      )
      await reload()
    } catch {
      // Reported centrally.
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  /**
   * Answer a branch with "mine": send this device's saves again, naming the
   * server's current as the one they build on.
   *
   * The files are read afresh from the preview rather than remembered from the
   * push that branched, since a branch leaves them unstamped and so still
   * pending. Saves alone, because a state has no channel to be current in.
   */
  const keepMine = async (): Promise<void> => {
    setBusy(true)
    try {
      const preview = await window.rommix.saves.pushPreview(romId)
      const paths = preview.files.filter((file) => file.kind === 'save').map((file) => file.path)
      if (paths.length === 0) {
        setBranched(false)
        notify(t('saves.nothingSent'), 'warn', subject())
        return
      }
      const result = await window.rommix.saves.pushSelected(romId, paths, true)
      const moved = result.saves
      setBranched(Boolean(result.branched))
      notify(
        result.failed > 0
          ? t('error.savesNotSent', { count: result.failed })
          : moved === 0
            ? t('saves.nothingSent')
            : t('saves.pushed', { count: moved }),
        result.failed > 0 || moved === 0 ? 'warn' : 'ok',
        subject()
      )
      await reload()
    } catch {
      // Reported centrally.
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  /**
   * Remove one save or state from the one end the button named.
   *
   * The other copy is deliberately left alone — that is what makes "delete the
   * bad one here, then pull RomM's" possible — so the list is reloaded
   * afterwards and the row comes back with the badge for whichever end is left.
   */
  const deleteAsset = async (asset: SaveAsset, scope: SaveDeleteScope): Promise<void> => {
    setDeleting(null)
    setBusy(true)
    try {
      await window.rommix.saves.remove(romId, asset.kind, asset.id, asset.fileName, scope)
      notify(
        t('saves.deleted', {
          file: asset.fileName,
          where: deleteScopeLabel(scope, t)
        })
      )
      await reload()
    } catch {
      // Reported centrally.
    } finally {
      setBusy(false)
    }
  }

  return {
    assets,
    waiting,
    reload,
    busy,
    progress,
    syncSaves,
    beginPush,
    sendPush,
    deleteAsset,
    confirmingPush,
    setConfirmingPush,
    deleting,
    setDeleting,
    branched,
    keepMine,
    noteBranched: () => setBranched(true)
  }
}
