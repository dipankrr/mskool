/**
 * Refusals that are questions: the save can go ahead if the person says yes,
 * and the screen sends it again saying so. Their own file, so a screen can read
 * them without loading the contracts.
 */

/** `askIfRepeated`: the same amount was taken minutes ago. Yes: send it without `askIfRepeated`. */
export const isRepeatQuestion = (message: string) => message.endsWith("Take it again?");

/** Closing a session with fees never billed. Yes: send it with `leaveUnbilled`. */
export const isUnbilledQuestion = (message: string) => message.endsWith("Close without them?");
