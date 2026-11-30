import type { RommRom, RommUser } from '@shared/types'

/**
 * What a game's RetroAchievements amount to for the person looking at it.
 *
 * The two halves arrive from opposite directions and are joined here rather
 * than in the tab: the achievements come with the game, the ones already earned
 * come with the user, and neither knows about the other. Keeping the join in a
 * module is what lets it be tested without a screen — which matters, because
 * the ways it can be quietly wrong are all about identity rather than layout.
 */

/** One achievement as the tab draws it: what it is, and whether it is had. */
export interface AchievementRow {
  /** RetroAchievements' own id, which the earned list does not name. */
  id: string
  /**
   * Unique per row, which `id` is not: a scraped set can carry entries with no
   * `ra_id` at all. Drawn as the React key and as `data-achievement`.
   */
  key: string
  title: string
  description: string
  points: number
  /** The badge to draw, which is a different picture once it has been earned. */
  badge: string | null
  earned: boolean
}

/** A game's achievements, and how far through them somebody is. */
export interface AchievementProgress {
  rows: AchievementRow[]
  earned: number
  /** Points earned and points there are, in that order. */
  points: number
  totalPoints: number
}

/**
 * The game's achievements in the order RetroAchievements lists them, each
 * marked with whether this user has it.
 *
 * Null where the game has none, which is not the same as having none earned:
 * the tab is absent for a game RetroAchievements does not cover, and present
 * and empty-handed for one nobody has started.
 *
 * The user may be null — signed out, or a server that has not answered — and
 * the answer is then the list with nothing earned, rather than nothing at all.
 * What the tab is mostly for is reading what a game *has*.
 */
export function achievementsOf(rom: RommRom, user: RommUser | null): AchievementProgress | null {
  const achievements = rom.merged_ra_metadata?.achievements ?? []
  if (achievements.length === 0) return null

  /*
   * The badges this user has earned.
   *
   * RomM fills the id on the earned list with the name of the achievement's
   * badge, and not with the achievement's id, so `badge_id` is what matches it.
   * Compared with `ra_id` nothing does, and every badge is drawn as locked,
   * which reads as a player who has earned nothing rather than as a comparison
   * that never had a chance.
   *
   * The game is found by its RetroAchievements id, not RomM's: `results` is one
   * entry per RA game, and a RomM id used here matches another game's row as
   * happily as none at all.
   *
   * The list is read as something that may not be there: RomM's schema requires
   * no field of `RAProgression`, and an account with no progression to report
   * answers with the object empty rather than with a list of no games. Nothing
   * earned, then, which is the answer for a game nobody has started anyway.
   */
  const progress = user?.ra_progression?.results?.find(
    (result) => rom.ra_id !== null && result.rom_ra_id === rom.ra_id
  )
  const earned = new Set((progress?.earned_achievements ?? []).map((one) => String(one.id)))

  const rows = [...achievements]
    // RetroAchievements orders a set so that it reads as a walkthrough of the
    // game. Sorted rather than trusted to arrive that way, and stable where a
    // scraped row has no order at all.
    .sort((left, right) => (left.display_order ?? 0) - (right.display_order ?? 0))
    .map((achievement, index): AchievementRow => {
      const id = String(achievement.ra_id ?? '')
      const has = Boolean(achievement.badge_id) && earned.has(String(achievement.badge_id))
      return {
        id,
        // Unique whatever the server sent. A scraped set can carry two entries
        // with no `ra_id` — the same shape `display_order ?? 0` is written for —
        // and two `<li key="">` siblings reconcile by position, so a badge and an
        // Earned pill can swap rows when the list re-sorts. `npm run test:app`
        // cannot address either row through `data-achievement` either.
        key: id || `row-${index}`,
        title: achievement.title ?? '',
        description: achievement.description ?? '',
        points: achievement.points ?? 0,
        badge: (has ? achievement.badge_path : achievement.badge_path_lock) ?? null,
        earned: has
      }
    })

  return {
    rows,
    earned: rows.filter((row) => row.earned).length,
    points: rows.reduce((sum, row) => sum + (row.earned ? row.points : 0), 0),
    totalPoints: rows.reduce((sum, row) => sum + row.points, 0)
  }
}
