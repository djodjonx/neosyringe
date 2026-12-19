export enum Color {
  Red,
  Green,
}

export namespace Box {
  export const size = 1;
}

export namespace Shapes {
  export interface Round {
    radius: number;
  }
}

export const red = Color.Red;

// Its value is not read: the native binding gives no value for a big integer literal yet, so the fact is the only answer.
export let tBigintLiteral!: 9n;
