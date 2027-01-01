// The text of a note the owner decides about (#308). A character that
// shows nothing gets a sign, so that no hidden text is released unseen,
// for example an instruction in Unicode tag characters.

const unseen =
  /(?:(?![\t\n\r])[\p{Cc}\p{Cf}\p{Cn}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\u{1107f}\u{16fe4}])+/gu;

// What an emoji or a word needs between two characters: one variation
// selector, one joiner, or both.
const joining = /^\ufe0f?[\u200c\u200d]?$/;

export const shownText = (text: string) =>
  text.replace(unseen, (run) =>
    joining.test(run) ? run : "\ufffd".repeat([...run].length),
  );
