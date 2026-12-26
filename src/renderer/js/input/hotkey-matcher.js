// Turns "key N is down / up" into "hotkey X is down / up". Pure logic: no DOM, no Electron.
//
// Extra keys do not matter (push-to-talk has to work while you run with W and Shift held), except
// that the longer hotkey wins: with M and Ctrl+M both set, Ctrl+M never fires M as well.

export class HotkeyMatcher {
  /** @type {{ id: string, keys: number[], down: boolean, blocked: boolean }[]} */
  #hotkeys = [];
  #pressed = new Set();

  /** Replaces the hotkeys. Returns the changes for the ones that were held: they are let go. */
  set(hotkeys) {
    const released = this.releaseAll();
    this.#hotkeys = hotkeys.map(({ id, keys }) => ({ id, keys, down: false, blocked: false }));
    return released;
  }

  /** @returns {{ id: string, down: boolean }[]} */
  key(vk, down) {
    if (down) this.#pressed.add(vk);
    else this.#pressed.delete(vk);

    const changes = [];
    const held = this.#hotkeys.filter((hotkey) => hotkey.keys.every((key) => this.#pressed.has(key)));
    for (const hotkey of this.#hotkeys) {
      const isHeld = held.includes(hotkey);
      if (!isHeld) hotkey.blocked = false;
      // Part of a longer one: stays quiet until its own keys have been let go.
      else if (held.some((other) => other.keys.length > hotkey.keys.length && hotkey.keys.every((key) => other.keys.includes(key)))) hotkey.blocked = true;

      const isDown = isHeld && !hotkey.blocked;
      if (isDown === hotkey.down) continue;
      hotkey.down = isDown;
      changes.push({ id: hotkey.id, down: isDown });
    }
    return changes;
  }

  releaseAll() {
    this.#pressed.clear();
    const changes = this.#hotkeys.filter((hotkey) => hotkey.down).map(({ id }) => ({ id, down: false }));
    for (const hotkey of this.#hotkeys) hotkey.down = hotkey.blocked = false;
    return changes;
  }
}
