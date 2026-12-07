import type { IError } from "../../abstractions/primitives.js";
import type { IToken, ITokenizer, TokenizationOptions } from "../../abstractions/processing.js";
import { TokenType } from "../../abstractions/processing.js";
import { Errors } from "../errors.js";
import { canBeginTwoCharacterOperator, isOperatorSpelling } from "../operators.js";
import { NumberValidator } from "../validation/validators.js";
import {
  hex4,
  isDigit,
  isHexDigit,
  isIdentifierStart,
  isLetter,
  isSurrogate,
  isTextCharacter,
  isValidSymbol,
  isWhitespace,
  isWordCharacter,
} from "../utils/chars.js";
import { TokenizationResult } from "./results.js";

const TEXT_DELIMITER = '"';
const ESCAPE = "\\";
const ESCAPES: Readonly<Record<string, string>> = { "\\": "\\", '"': '"', n: "\n", t: "\t" };

/** Immutable token. */
export class Token implements IToken {
  /**
   * @param line Line of the first character of the token, from 1 (the {@link Tokenizer} gives the line of the text it
   * tokenizes).
   * @param column Column of the first character of the token, from 1.
   * @param unit Unit suffix of a Number token (`cm` of `250cm`, Units).
   */
  constructor(
    readonly type: TokenType,
    readonly value: string,
    readonly line?: number,
    readonly column?: number,
    readonly unit?: string,
  ) {
    Object.freeze(this);
  }

  /** `(Operator: '+')` */
  toString(): string {
    const display = this.value.replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("\t", "\\t");
    return `(${this.type}: '${display}'${this.unit === undefined ? "" : ` '${this.unit}'`})`;
  }
}

/** Signals a syntax error inside the tokenizer; never leaves {@link Tokenizer.tokenize}. */
class TokenizationError extends Error {
  constructor(readonly error: IError) {
    super(error.message);
  }
}

/** State of the tokenization: the tokens and the open token (docs/semantics/tokenization.md). */
class TokenizationState {
  readonly tokens: Token[] = [];
  mode: TokenType = TokenType.None;
  current = "";
  // Number flags
  dotPresent = false;
  exponentPresent = false;
  hexadecimal = false;
  /** The unit suffix of the open Number token (Units), or `undefined`. */
  unit: string | undefined = undefined;
  // Text flags
  escapeSequence = false;
  // Position of the open token
  line = 0;
  column = 0;

  get isTokenOpen(): boolean {
    return this.mode !== TokenType.None;
  }

  open(mode: TokenType, line: number, column: number): void {
    this.mode = mode;
    this.current = "";
    this.line = line;
    this.column = column;
  }

  append(c: string): void {
    this.current += c;
  }

  close(): void {
    this.tokens.push(new Token(this.mode, this.current, this.line, this.column, this.unit));
    this.mode = TokenType.None;
    this.current = "";
    this.dotPresent = false;
    this.exponentPresent = false;
    this.hexadecimal = false;
    this.unit = undefined;
    this.escapeSequence = false;
  }

  insert(type: TokenType, value: string, line: number, column: number): void {
    this.tokens.push(new Token(type, value, line, column));
  }
}

/** Tokenization of one line. */
class LineRun {
  #index = 0;

  constructor(
    private readonly line: string,
    private readonly lineNumber: number,
    private readonly state: TokenizationState,
    private readonly options: TokenizationOptions,
  ) {}

  private get previous(): string | undefined {
    return this.#index > 0 ? this.line[this.#index - 1] : undefined;
  }

  private get next(): string | undefined {
    return this.line[this.#index + 1];
  }

  private open(mode: TokenType): void {
    this.state.open(mode, this.lineNumber, this.#index + 1);
  }

  private insert(type: TokenType, value: string, offset = 0): void {
    this.state.insert(type, value, this.lineNumber, this.#index + 1 + offset);
  }

  private syntaxError(message: string): TokenizationError {
    return new TokenizationError(
      Errors.syntaxError(`${message} (line ${this.lineNumber}, column ${this.#index + 1}).`),
    );
  }

  execute(): void {
    const state = this.state;
    for (this.#index = 0; this.#index < this.line.length; this.#index++) {
      const c = this.line[this.#index]!;
      // Unicode characters are allowed only inside text literals (a surrogate pair is one code point)
      const allowed =
        state.mode === TokenType.Text ? isSurrogate(c) || isTextCharacter(c.charCodeAt(0)) : isValidSymbol(c);
      if (!allowed) throw this.syntaxError(`Invalid symbol U+${hex4(c)}`);
      switch (state.mode) {
        case TokenType.None:
          this.start(c);
          break;
        case TokenType.Operator:
          this.continueOperator(c);
          break;
        case TokenType.Identifier:
          this.continueIdentifier(c);
          break;
        case TokenType.Number:
          this.continueNumber(c);
          break;
        case TokenType.Text:
          this.continueText(c);
          break;
      }
    }
    // End of the line
    if (state.mode === TokenType.Text) {
      throw this.syntaxError("Unclosed text literal; a text literal must be a single-line character sequence");
    }
    if (state.isTokenOpen) this.close();
  }

  private start(c: string): void {
    const state = this.state;
    if (isWhitespace(c)) return;
    if (isDigit(c)) {
      this.open(TokenType.Number);
      state.append(c);
    } else if (isIdentifierStart(c)) {
      this.open(TokenType.Identifier);
      state.append(c);
    } else if (c === TEXT_DELIMITER) {
      this.insert(TokenType.Operator, c);
      this.state.open(TokenType.Text, this.lineNumber, this.#index + 2);
    } else if (c === "." && this.next !== undefined && isDigit(this.next)) {
      this.open(TokenType.Number);
      state.append(c);
      state.dotPresent = true;
    } else {
      this.open(TokenType.Operator);
      state.append(c);
      // A character that cannot begin a 2-character operator is closed at once (conformance I1)
      if (!canBeginTwoCharacterOperator(c)) this.close();
    }
  }

  private continueOperator(c: string): void {
    if (isOperatorSpelling(this.state.current + c)) {
      this.state.append(c);
      this.close();
      return;
    }
    this.close();
    this.start(c);
  }

  private continueIdentifier(c: string): void {
    if (isWordCharacter(c)) {
      this.state.append(c);
      return;
    }
    this.close();
    this.start(c);
  }

  private continueNumber(c: string): void {
    const state = this.state;
    if (state.unit !== undefined) {
      this.continueUnit(c);
      return;
    }
    if (isDigit(c) || c === "_") {
      state.append(c);
    } else if (c === ".") {
      if (state.dotPresent || state.hexadecimal || state.exponentPresent) {
        throw this.syntaxError(`Unexpected '.' in number literal '${state.current}'`);
      }
      state.append(c);
      state.dotPresent = true;
    } else if (isLetter(c) && this.extendsNumber(c)) {
      state.append(c);
    } else if (isLetter(c) && this.options.unitSuffixes === true && !state.hexadecimal) {
      this.openUnit(c);
    } else if (
      (c === "+" || c === "-") &&
      (this.previous === "e" || this.previous === "E") &&
      !state.hexadecimal &&
      this.next !== undefined &&
      isDigit(this.next)
    ) {
      // Sign of the exponent
      state.append(c);
    } else if (c === TEXT_DELIMITER) {
      throw this.syntaxError(`Unexpected quotation mark after number literal '${state.current}'`);
    } else {
      // Letter, white space or operator character
      this.close();
      this.start(c);
    }
  }

  /**
   * A letter that does not extend the number opens its unit suffix (Units, docs/standards/units/README.md#unit-literals,
   * rule 1). An exponent marker without digits is the first letter of the suffix (rule 2): `5em` is `5` and `em`.
   */
  private openUnit(c: string): void {
    const state = this.state;
    const last = state.current.at(-1);
    if (state.exponentPresent && (last === "e" || last === "E")) {
      state.current = state.current.slice(0, -1);
      state.exponentPresent = false;
      state.unit = last + c;
    } else {
      state.unit = c;
    }
  }

  /** A character after the start of a unit suffix (rule 3). */
  private continueUnit(c: string): void {
    const state = this.state;
    const next = this.next;
    if (isWordCharacter(c)) {
      state.unit += c;
    } else if (c === "/" && next !== undefined && isLetter(next) && this.joined(2)) {
      state.unit += c;
    } else if (c === "^" && next !== undefined && isDigit(next) && this.joined(2)) {
      state.unit += c;
    } else if (c === "^" && next === "-" && isDigit(this.line[this.#index + 2] ?? "") && this.joined(3)) {
      state.unit += "^-";
      this.#index++;
    } else {
      this.close();
      this.start(c);
    }
  }

  /**
   * Whether the current character and the `count - 1` characters after it directly follow the characters before them
   * in the original formula, without white space that the clean-up removed (`10m / x` is a division, conformance I38).
   */
  private joined(count: number): boolean {
    const follows = this.options.follows;
    if (follows === undefined) return true;
    for (let i = 0; i < count; i++) {
      if (!follows(this.lineNumber, this.#index + 1 + i)) return false;
    }
    return true;
  }

  private extendsNumber(c: string): boolean {
    const state = this.state;
    if (state.hexadecimal) return isHexDigit(c);
    if ((c === "x" || c === "X") && state.current === "0") {
      state.hexadecimal = true;
      return true;
    }
    if ((c === "e" || c === "E") && !state.exponentPresent) {
      state.exponentPresent = true;
      return true;
    }
    return false;
  }

  private continueText(c: string): void {
    const state = this.state;
    if (state.escapeSequence) {
      const output = ESCAPES[c];
      if (output === undefined) throw this.syntaxError(`Invalid escape sequence '\\${c}'`);
      state.append(output);
      state.escapeSequence = false;
    } else if (c === TEXT_DELIMITER) {
      state.close();
      this.insert(TokenType.Operator, c);
    } else if (c === ESCAPE) {
      state.escapeSequence = true;
    } else {
      state.append(c);
    }
  }

  private close(): void {
    const { mode, current } = this.state;
    if (mode === TokenType.Number && !NumberValidator.isValidNumber(current)) {
      throw this.syntaxError(`Invalid number literal '${current}'`);
    }
    if (mode === TokenType.Operator && !isOperatorSpelling(current)) {
      throw this.syntaxError(`Unknown operator '${current}'`);
    }
    this.state.close();
  }
}

/**
 * Tokenization stage (docs/semantics/tokenization.md): splits the cleaned formula into operator, identifier,
 * number and text tokens. Lines are separated by a new line operator token. A text literal is three tokens:
 * `"`, the text (escape sequences resolved) and `"`. Every token has the line and the column of its first character
 * in the tokenized text (the new line token: one column after the end of its line).
 */
export class Tokenizer implements ITokenizer {
  tokenize(expression: string, options: TokenizationOptions = {}): TokenizationResult {
    const state = new TokenizationState();
    const lines = expression.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
    try {
      lines.forEach((line, i) => {
        new LineRun(line, i + 1, state, options).execute();
        if (i < lines.length - 1) state.insert(TokenType.Operator, "\n", i + 1, line.length + 1);
      });
    } catch (error) {
      if (error instanceof TokenizationError) return new TokenizationResult(state.tokens, error.error);
      throw error;
    }
    return new TokenizationResult(state.tokens);
  }
}
