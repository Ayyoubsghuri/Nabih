/** The board the user chose for a conversation; none = its own. */
const KEY = "nabih_boards";
const all = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } };
export const chosenBoard = (conv: string): string | undefined => all()[conv];
export function chooseBoard(conv: string, board: string): void {
  // The last 500 conversations: more would only fill the memory of the window.
  const { [conv]: _, ...rest } = all();
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-499), [conv, board]]))); } catch { /* the memory of the window is full: the choice is not kept */ }
}
