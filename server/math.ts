/** Safe recursive-descent math parser (no eval). */
// ---------- Safe Recursive-Descent Math Parser ----------

type Token =
  | { type: "number"; value: number }
  | { type: "ident"; value: string }
  | { type: "op"; value: string }
  | { type: "paren"; value: "(" | ")" }
  | { type: "comma" };

function tokenizeMath(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch) || ch === ",") {
      if (ch === ",") tokens.push({ type: "comma" });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      while (i < input.length && /[0-9.]/.test(input[i])) {
        numStr += input[i++];
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error(`Invalid number: ${numStr}`);
      tokens.push({ type: "number", value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = "";
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        ident += input[i++];
      }
      tokens.push({ type: "ident", value: ident.toLowerCase() });
      continue;
    }
    if ("+-*/^%".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in expression`);
  }
  return tokens;
}

const MATH_CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

const MATH_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: (x) => Math.sqrt(x),
  abs: (x) => Math.abs(x),
  round: (x, d = 0) => {
    const factor = 10 ** Math.trunc(d);
    return Math.round(x * factor) / factor;
  },
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  log: (x) => Math.log10(x),
  ln: (x) => Math.log(x),
  exp: (x) => Math.exp(x),
  pow: (a, b) => Math.pow(a, b),
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
};

export function safeEvaluateMath(expression: string): number {
  const cleaned = expression
    .replace(/\*\*/g, "^")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-");
  if (cleaned.length > 300) throw new Error("Expression is too long (max 300 characters).");
  const tokens = tokenizeMath(cleaned);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (true) {
      const next = peek();
      if (next && next.type === "op" && (next.value === "+" || next.value === "-")) {
        consume();
        const right = parseTerm();
        left = next.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (true) {
      const next = peek();
      if (next && next.type === "op" && (next.value === "*" || next.value === "/" || next.value === "%")) {
        consume();
        const right = parsePower();
        if (next.value === "*") left *= right;
        else if (next.value === "/") {
          if (right === 0) throw new Error("Division by zero");
          left /= right;
        } else {
          left %= right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    const next = peek();
    if (next && next.type === "op" && next.value === "^") {
      consume();
      return Math.pow(base, parsePower());
    }
    return base;
  }

  function parseUnary(): number {
    const next = peek();
    if (next && next.type === "op" && (next.value === "+" || next.value === "-")) {
      consume();
      const value = parseUnary();
      return next.value === "-" ? -value : value;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error("Unexpected end of expression");
    if (tok.type === "number") {
      consume();
      return tok.value;
    }
    if (tok.type === "paren" && tok.value === "(") {
      consume();
      const value = parseExpression();
      const closing = peek();
      if (!closing || closing.type !== "paren" || closing.value !== ")") {
        throw new Error("Missing closing parenthesis");
      }
      consume();
      return value;
    }
    if (tok.type === "ident") {
      consume();
      const next = peek();
      if (next && next.type === "paren" && next.value === "(") {
        const fn = MATH_FUNCTIONS[tok.value];
        if (!fn) throw new Error(`Unsupported function: ${tok.value}`);
        consume();
        const args: number[] = [];
        const firstArgTok = peek();
        if (!(firstArgTok?.type === "paren" && firstArgTok.value === ")")) {
          args.push(parseExpression());
          while (peek()?.type === "comma") {
            consume();
            args.push(parseExpression());
          }
        }
        const closing = peek();
        if (!closing || closing.type !== "paren" || closing.value !== ")") {
          throw new Error(`Missing closing parenthesis after ${tok.value}(...)`);
        }
        consume();
        return fn(...args);
      }
      if (tok.value in MATH_CONSTANTS) return MATH_CONSTANTS[tok.value];
      throw new Error(`Unknown identifier: ${tok.value}`);
    }
    throw new Error("Invalid syntax in expression");
  }

  const result = parseExpression();
  if (pos < tokens.length) throw new Error("Unexpected trailing tokens in expression");
  if (!Number.isFinite(result)) throw new Error("Expression evaluated to a non-finite number");
  return result;
}

