/**
 * Undo/Redo Command History Stack.
 */

export class CommandHistory {
  constructor(initialState, maxDepth = 50) {
    this.past = [];
    this.present = initialState;
    this.future = [];
    this.maxDepth = maxDepth;
  }

  push(nextState) {
    if (nextState === this.present) {
      return this.present;
    }
    this.past.push(this.present);
    if (this.past.length > this.maxDepth) {
      this.past.shift();
    }
    this.present = nextState;
    this.future = [];
    return this.present;
  }

  canUndo() {
    return this.past.length > 0;
  }

  canRedo() {
    return this.future.length > 0;
  }

  undo() {
    if (!this.canUndo()) {
      return this.present;
    }
    this.future.unshift(this.present);
    this.present = this.past.pop();
    return this.present;
  }

  redo() {
    if (!this.canRedo()) {
      return this.present;
    }
    this.past.push(this.present);
    this.present = this.future.shift();
    return this.present;
  }

  reset(state) {
    this.past = [];
    this.present = state;
    this.future = [];
  }
}
