/**
 * What the server answers to `askIfRepeated` when the same amount was taken from
 * the student minutes ago: a question. Sending the payment again without
 * `askIfRepeated` is the yes. Its own file, so a screen can read it without
 * loading the contracts.
 */
export const isRepeatQuestion = (message: string) => message.endsWith("Take it again?");
