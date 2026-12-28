# The POORIA Language Specification — Version 0.1.0

POORIA is a general-purpose, statically-typed programming language with an
English-sentence surface syntax. Every statement is a sentence that ends with
a period. Blocks are opened with intro words (`then`, `do`) and closed with
`end`. There is no `=` operator anywhere in the language: values are given
with `be`, and changed with `set ... to ...`.

This document is the normative specification for POORIA 0.1.

---

## 1. Design identity

| Decision | Choice |
|---|---|
| Statement terminator | `.` (full stop) — statements read as sentences |
| Block delimiters | intro word (`then` / `do`) ... `end` — no braces for code, no indentation rules |
| Assignment | `set x to 10.` — there is no `=` operator |
| Declaration | `let x be 10.` / constant `fix PI be 3.14.` |
| Comments | `#` to end of line |
| Namespacing | `Module.member` (a `.` directly before an identifier) |
| Module import | `use Math.` |
| Logic words | `and`, `or`, `not` |
| Types | named with `as`: `let n as Int be 3.` |
| Execution | compiled to custom bytecode (`.pbc`), executed by the POORIA VM |

### 1.1 Example program

```pooria
use Math.

fix LIMIT as Int be 100.

function fizzbuzz(n as Int) as Void
  for i from 1 to n do
    if i % 15 == 0 then
      print("FizzBuzz").
    else if i % 3 == 0 then
      print("Fizz").
    else if i % 5 == 0 then
      print("Buzz").
    else
      print(to_text(i)).
    end
  end
end

fizzbuzz(LIMIT).
```

---

## 2. Lexical structure

### 2.1 Source text

Source files are UTF-8 encoded, conventionally named `*.pooria`. Line endings
`\n` or `\r\n` are accepted. The reader tracks byte offset, line, and column
(1-based) for every token.

### 2.2 Whitespace and comments

Spaces, tabs, newlines and carriage returns separate tokens and are otherwise
ignored. A comment runs from `#` to the end of the line and is discarded.
There are no block comments in 0.1.

### 2.3 Identifiers

```
ident := (letter | "_") { letter | digit | "_" }
letter := "A".."Z" | "a".."z"
digit := "0".."9"
```

Identifiers are case-sensitive and may not be a reserved word.

### 2.4 Keywords

```
use      type     function native   as
let      fix      be       set      to
if       then     else     while    do
for      in       from     by
return   break    continue raise
attempt  rescue   end
and      or       not
true     false    nil
```

### 2.5 Literals

**Integers** — decimal with optional `_` separators, or `0x` hex:

```
42   1_000   0xFF   0xdead_beef
```

Integers are 64-bit signed (`Int`).

**Floats** — decimal point and/or exponent:

```
3.14   1_0.5   2e10   6.02e-23   1.5E+3
```

A `.` is part of a number only when it sits *between* digits (before) and a
digit follows it. `5.5` is one number; `5.` followed by space is the integer
`5` and a statement terminator. Floats are IEEE-754 binary64 (`Num`).

**Booleans** — `true`, `false` (type `Bool`).

**Nil** — `nil` (type `Nil`; see §5.6).

**Strings** — double-quoted, may span lines, escapes:

```
"hello"    "line\n"    "tab\there"    "quote: \""    "back\\slash"
```

Strings are immutable UTF-8 sequences (type `Text`).

### 2.6 Operators and punctuation

```
+  -  *  /  %            arithmetic
==  !=  <  <=  >  >=      comparison
(  )  [  ]  {  }          grouping, indexing, literals
,  :                      separators
.                         statement terminator, OR member access
```

**The dual role of `.`.** The lexer uses two characters of lookahead:

* `.` immediately followed by a letter or `_`  → **member access** (`p.x`, `Math.sqrt`).
* `.` immediately followed by a digit, *and* the previous token can end a
  number → continues a float literal (`5.5`).
* anything else → **statement terminator** (`set x to 5.`).

So `a.b` is member access, `a. b` ends the statement, and `5.5` is a float
while `5 .` is an integer followed by a full stop.

---

## 3. Program structure

```
program   := { item }
item      := use_stmt | type_decl | func_decl | stmt
use_stmt  := "use" ( IDENT | STRING ) "."
```

A program is a sequence of items. `use` imports a module (§8). A module's
items execute top-to-bottom exactly once at program start, in dependency
order.

---

## 4. Declarations

### 4.1 Variables

```
let_decl := "let" IDENT [ "as" type ] "be" expr "."
fix_decl := "fix" IDENT [ "as" type ] "be" expr "."
set_stmt := "set" lvalue "to" expr "."
lvalue   := IDENT | postfix_index | postfix_field
```

* `let` introduces a mutable binding. Re-executing the same `let` (e.g. in a
  loop) creates a *fresh* binding each time.
* `fix` introduces an immutable binding; assigning to it is a compile error.
* `set` assigns to an existing binding, an index (`set a[0] to 9.`), or a
  record field (`set p.x to 9.`). Assigning to an undeclared name is a
  compile error.

```pooria
let counter as Int be 0.
set counter to counter + 1.
fix NAME as Text = "nobody"   # INVALID — no `=`; use `be`
```

### 4.2 Functions

```
func_decl := "function" IDENT [ tparams ] "(" [ params ] ")" [ "as" type ] block "end"
params    := param { "," param }
param     := IDENT "as" type
```

Functions are first-class values; a `function ... end` expression with no
name is an anonymous function (closure):

```pooria
function add(a as Int, b as Int) as Int
  return a + b.
end

let double be function(x as Int) as Int
  return x * 2.
end.
```

A function without `as <type>` returns `Void`. `return.` returns nothing.
Falling off the end of a `Void` function returns implicitly; falling off a
non-`Void` function is a compile error.

Calling: `f(a, b)`. Argument count and types are checked at compile time.

Top-level function **signatures are hoisted**: named functions in a
module are visible to each other regardless of declaration order, so
mutual recursion and forward calls work. Execution stays
top-to-bottom — the closure is created when its declaration line runs,
so *calling* a function before that line has executed raises a runtime
error. Signatures may only mention record types declared earlier in the
module (and `use`d modules declared earlier); bodies follow the usual
scope rules (§5.7).

### 4.3 Record types

```
type_decl := "type" IDENT "{" [ field { "," field } ] "}"
field     := IDENT "as" type
```

```pooria
type Point { x as Int, y as Int }

let origin be Point { x: 0, y: 0 }.
set origin.y to 3.
```

Records are mutable reference values. `==` on records compares identity.
Field access `e.name` is checked against the declared field list.

### 4.4 Native functions

```
native_decl := "native" IDENT "(" [ params ] ")" [ "as" type ] "."
```

Declares a function implemented by the POORIA runtime itself (for example
`native sqrt(x as Num) as Num.` inside the Math module). Native declarations
have no body; the name must be provided by the VM's native registry or the
program fails to load.

---

## 5. Type system

### 5.1 Types

| Type | Meaning |
|---|---|
| `Int` | 64-bit signed integer |
| `Num` | IEEE-754 binary64 float |
| `Bool` | `true` / `false` |
| `Text` | immutable UTF-8 string |
| `Void` | result of a function that returns nothing |
| `Nil` | the type of `nil` |
| `Any` | accepts any value (top type) |
| `Func` | any function value |
| `Error` | runtime error object, with `message` and `kind` fields |
| `List[T]` | dynamic array of `T` |
| `Map[K, V]` | hash map from `K` to `V` |
| `M` | any declared record type `M`, or a module type |

```
type := "Int" | "Num" | "Bool" | "Text" | "Void" | "Nil"
      | "Any" | "Func" | "Error"
      | IDENT [ "[" type { "," type } "]" ]
```

Map keys must be hashable: `Text`, `Int`, `Bool` or `Nil` are the only
key types the runtime hashes. A `Map[Num, …]` annotation, or a literal
key of any other type, is a compile error. `Any` keys are allowed for
dynamic maps and checked at runtime (a non-hashable key raises `fault`).

### 5.2 Literal types

`42` is `Int`, `3.14` is `Num`, `"x"` is `Text`, `true` is `Bool`,
`nil` is `Nil`, `[1,2]` is `List[Int]`, `[]` is `List[Any]`,
`{"a": 1}` is `Map[Text, Int]`.

Element (and key/value) types of a literal **join**: equal types stay,
an `Int`/`Num` pair widens to `Num` (so `[1, 2.5]` is `List[Num]` and
is *not* assignable to `List[Int]`), and any other mix gives `Any`
(`[1, "s"]` is `List[Any]`).

### 5.3 Compatibility (`A accepts B`) and assignability

Two rules are distinguished.

**Equality-based compatibility** — used by `==` / `!=` (compared in
either direction) and by dynamic map-key lookup. The checker accepts a
value of type `B` where `A` is required when:

1. `A == B`, or
2. `A == Any` or `B == Any` (Any compares with everything, both ways), or
3. `A` is `Num` and `B` is `Int` (widening), or
4. both are `List[·]` / `Map[·,·]` and their element (key/value) types
   are compatible, or
5. `A == Func`, or `A == Error` and `B == Error`, or
6. `B == Nil` with `A == Any` — nil flows only into `Any` (a
   `let x as Text be nil.` is a compile error).

**Assignability** — used by `let` / `fix` / `set` annotations, call
arguments, return values and record fields. It is stricter:

1. `A == B`, or
2. `A == Any` (Any accepts any value — but a value of type `Any` never
   flows *into* a concrete `A`; use the `Conversion` module, §12.7), or
3. `A` is `Num` and `B` is `Int` (widening), or
4. both are `List[·]` and their element types are **mutually**
   assignable; both are `Map[·,·]` and their key and value types are
   mutually assignable. Mutable collections are **invariant**:
   `List[Int]` and `List[Num]` do not convert in either direction,
   because writes through one alias would violate the other, or
5. `A == Func`, or `A == Error` and `B == Error`.

A `List` / `Map` **literal** in an assignable position adapts to the
annotation: an empty literal takes the annotated type; elements widen
`Int → Num` where required; map keys must match exactly (keys are
hashed and never widen); nested literals adapt recursively.

An **untyped parameter** (`List[Any]`, `Map[Any, Any]`) accepts any
list or map — an untyped view of the caller's collection (§12.3).

Everything else is a compile error. There are no implicit conversions other
than `Int → Num`.

Widening is materialized at runtime: the compiler emits an explicit
conversion wherever an `Int`-typed expression flows into a `Num`-typed
position (annotation, assignment, argument, return, record field), so
`Num`-typed slots hold `Num` values. Arithmetic and comparison operators
additionally coerce a mixed `Int`/`Num` pair that arrives through `Any`.

### 5.4 Inference

* `let x be e.` infers `e`'s type; an explicit `as T` annotation must be
  accepted by the compatibility rule.
* Every function parameter and every record field requires a declared type.
* The type of `e1 + e2` is the common type of the operands (`Int+Int→Int`,
  `Num+Num→Num`, `Text+Text→Text`); mixed kinds are errors.

### 5.5 Operator typing

* Arithmetic `+ - * / %`: both operands `Int` or both `Num`
  (`+` also `Text + Text` → concatenation).
* Comparison `< <= > >=`: both `Int` or both `Num` or both `Text`, result `Bool`.
* `== !=`: operands compatible in either direction, result `Bool`.
* `and or not`: operands must be `Bool`, result `Bool`.
* Unary `-`: `Int` or `Num`.
* Indexing `e[i]`: `e` is `List[T]` (`i` is `Int`, result `T`),
  `Map[K,V]` (`i` accepts `K`, result `V` — a missing key raises `fault`),
  `Text` (`i` is `Int`, result `Text`: the `i`-th **code point** as a
  1-character `Text`; indices are code-point positions, not byte offsets,
  and an out-of-range index raises `fault`), or `Any` (dynamic read:
  result `Any`; the runtime raises `fault` when the value is not
  indexable). List out-of-range indexing also raises `fault`.
  Index-**assignment** through `Any` is a compile error — writes require
  a concrete container type.
* Member `e.f`: `e` is a record (field type), a module (member type), or
  `Error` (`.message`, `.kind` — both `Text`).

### 5.6 Truthiness

Conditions of `if`/`while` must be exactly `Bool`. There is no truthiness
coercion.

### 5.7 Numeric behavior and overflow

* `Int` is 64-bit two's complement. Integer `+ - *` and unary `-` are
  **checked**: on overflow they raise a catchable `Error` of kind `fault`
  (`integer overflow in +`, …) — values never wrap silently.
* Integer `/` truncates toward zero: `7 / 2` is `3`, `-7 / 2` is `-3`.
  `INT64_MIN / -1` raises `fault` (`integer overflow in /`).
* Integer `%` takes the sign of the dividend (C99): `7 % 3` is `1`,
  `-7 % 3` is `-1`, `7 % -3` is `1`. `INT64_MIN % -1` is `0`.
* Division or modulo by zero raises `fault` (`division by zero` /
  `modulo by zero`).
* `Num` is IEEE-754 binary64 with **no** extra checks: overflow yields
  `inf`, invalid operations yield `NaN`, and they propagate per IEEE-754
  (comparisons involving `NaN` are false, `NaN != NaN` is true).

### 5.8 Scope

* Module top level: globals of that module.
* Function body and every nested block: locals, block-scoped. An inner
  binding shadows an outer one. Sibling blocks do not see each other.
* Closures capture enclosing locals **by reference** (boxed cells): mutations
  inside the closure are visible outside for as long as the closure lives.
* Names resolve innermost-out, then to prelude builtins (§7.1), otherwise the
  compile fails.

### 5.9 Generic declarations

Named type and function declarations may declare **type parameters**:

```
type Box[T] { v as T, tag as Text }
type Pair[A, B] { left as A, right as B }
function id[T](x as T) as T
  return x.
end
function make_pair[A, B](a as A, b as B) as Pair[A, B]
  return Pair { left: a, right: b }.
end
```

Rules:

* **Where they may appear**: on `type` and `function` declarations only.
  Anonymous functions have no parameter list of their own; their bodies
  see the enclosing declaration's parameters (type declarations are
  top level, so an anonymous function inside a generic function sees
  that function's parameters).
* **Names**: parameters are identifiers that may not repeat and may not
  shadow a built-in type name (`Int`, `Num`, `Bool`, `Text`, `Void`,
  `Nil`, `Any`, `Func`, `Error`, `List`, `Map`) — the parser rejects
  both violations.
* **References**: `Name[Args]` in any type position resolves `Name` to a
  record declaration and requires exactly as many arguments as the
  declaration has parameters; the arguments are resolved recursively.
  Built-in types take no arguments. Inside the declaration, each
  parameter name is in scope in field types, parameter types and the
  return type, and denotes an abstract type variable.
* **Record-literal inference**: `Box { v: 1 }` binds `T` by unifying
  each provided field's value type with the corresponding field type
  (recursively through `List`/`Map`/nested record arguments). Every
  parameter must be determined by some field; otherwise the compile
  fails with `cannot infer type parameter`.
* **Call inference**: a call binds the function's parameters from the
  argument types with the same unification, then checks each argument
  against the *substituted* parameter type and derives the return type
  from the substituted return type. A parameter that no argument
  determines and that appears in the return type is an error
  (`cannot infer type parameter ... for call to ...`); there are no
  explicit call-site type arguments in 0.1 (`f[Int](x)` is not
  syntax).
* **Checking is parametric**: the body is checked once, with every
  parameter abstract. A value of type `T` may be stored, passed where
  `T` (or `Any`) is expected, compared, converted with `to_text`/
  `type_of`, and returned — nothing else: `Any` does not flow *into*
  `T`, arithmetic and ordering on `T` are rejected, and assigning `Int`
  to `T` fails unless `T` was inferred as `Int`.
* **Variance**: generic record types are **invariant** in their type
  arguments, like `List`/`Map`: `Box[Int]` is not assignable to
  `Box[Text]` (records are mutable). `Box[Num]` does not accept
  `Box[Int]` either — there is no covariant widening of type
  arguments.
* **Inference conflict**: if two arguments bind the same parameter to
  different types (`two(1, "s")` for `two[T](a as T, b as T)`), the
  compile fails with `type parameter ... inferred as both ...`.
* **Runtime model**: type parameters are **erased**. One record shape
  and one function body are compiled per declaration; values carry
  their dynamic tags at runtime exactly as for untyped code, and all
  checking above happens before execution. No monomorphised copies are
  emitted, and bytecode (§9) is unchanged by generics.
* **Not in 0.1**: constraints/traits on parameters, generic anonymous
  functions, explicit call-site type arguments, and inference from the
  expected type when no argument determines a parameter (see §10).

---

## 6. Statements

```
block := { stmt }

stmt := let_decl | fix_decl | set_stmt
      | if_stmt | while_stmt | for_stmt
      | return_stmt | break_stmt | continue_stmt
      | raise_stmt | attempt_stmt
      | func_decl | expr_stmt

expr_stmt  := expr "."                      # value discarded (REPL prints it)

if_stmt    := "if" expr "then" block { "else" "if" expr "then" block } [ "else" block ] "end"
while_stmt := "while" expr "do" block "end"
for_stmt   := "for" IDENT "in" expr "do" block "end"
            | "for" IDENT "from" expr "to" expr [ "by" expr ] "do" block "end"

return_stmt := "return" [ expr ] "."
break_stmt  := "break" "."
continue_stmt := "continue" "."
raise_stmt  := "raise" expr "."
attempt_stmt := "attempt" block "rescue" [ IDENT "as" type ] block "end"
```

**`else if` chains.** An `else` directly followed by `if` — including
across line breaks — is parsed as an else-if *chain* link, not as a
nested statement: the whole `if`/`else if`/`else` sequence shares the
single trailing `end` (as in the §1.1 example). Consequently an else
block cannot *begin* with a nested `if`; write the chain form instead.

### 6.1 `for ... in`

Iterates:

* `List[T]` — each element (type `T`),
* `Map[K,V]` — each key (type `K`), values via `m[k]`,
* `Text` — each character as a 1-character `Text`.

### 6.2 `for ... from ... to ... [by ...]`

A counted loop over `Int` bounds. `to` is **inclusive** when the step
reaches it; the loop runs while the counter has not passed the end, so:

* `by 1` (default): `i` takes `start, start+1, …, end`.
* `by -1`: counts downward; `end` may be smaller than `start`.
* `by 0` is a runtime error.

### 6.3 Control flow

`break` leaves the innermost loop; `continue` starts its next iteration.
Both may cross `attempt` boundaries (the VM discards the handlers correctly).
`return` leaves the function immediately; `return` inside `rescue` is legal.

### 6.4 Errors

`raise e.` aborts the current computation with error value `e` (a `Text` is
wrapped into an `Error` with that message). A raised error unwinds the call
stack to the nearest enclosing `attempt` of the running function:

```pooria
attempt
  risky().
rescue problem as Error
  print(problem.message).
end
```

If no handler exists the program stops with exit code 1 and prints a stack
trace. Every runtime fault (division by zero, index out of range, wrong
operand types, field not found, call-stack overflow) is raised as an `Error`
value, so user code can catch its own faults:

```pooria
attempt
  let x be 1 / 0.
rescue e as Error
  print(e.message).    # "division by zero"
end
```

Errors that occur inside `rescue` blocks propagate outward. If a `rescue`
block finishes normally, the error is considered handled.

---

## 7. Expressions

### 7.1 Prelude

Every module implicitly has these bindings (no `use` needed):

```
print(v as Any) as Void      # write v to stdout, formatted, + newline
input(prompt as Text) as Text # write prompt, read a line from stdin
len(v as Any) as Int          # Text code points, List items, Map entries
type_of(v as Any) as Text     # name of the runtime type
to_text(v as Any) as Text     # canonical formatting
to_int(v as Text) as Int      # parse; raises on bad input
to_num(v as Text) as Num      # parse; raises on bad input
assert(cond as Bool, msg as Text) as Void
                              # no-op when cond; otherwise raises
                              # "assertion failed: <msg>" (kind "assertion")
```

Formatting of container values (`print`, `to_text`, diagnostics) is
**depth-limited to 64**: a value nested more deeply — for example a
list that contains itself — prints as `[...]` / `{...}` at the limit
instead of recursing forever. Ordinary programs (nesting far below 64)
are unaffected.

### 7.2 Operator precedence (lowest to highest)

| Level | Operators | Associativity |
|---|---|---|
| 1 | `or` | left |
| 2 | `and` | left |
| 3 | `not` (prefix) | unary |
| 4 | `== != < <= > >=` | left (chains allowed) |
| 5 | `+ -` | left |
| 6 | `* / %` | left |
| 7 | `-` (prefix) | unary |
| 8 | `f(...)` `e[i]` `e.f` | postfix, left |

```pooria
not a and b          # == (not a) and b
x + y * 2 < limit    # x + (y*2) < limit
```

### 7.3 Primary expressions

```
INT | FLOAT | STRING | true | false | nil
| IDENT
| "(" expr ")"
| "[" [ expr { "," expr } ] "]"              # list literal
| "{" [ key ":" expr { "," key ":" expr } ] "}"  # map literal; key := expr
| IDENT "{" [ IDENT ":" expr { "," ... } ] "}"   # record literal
| "function" "(" [ params ] ")" [ "as" type ] block "end"   # anonymous fn
```

### 7.4 Short circuit

`a and b` evaluates `b` only when `a` is `true`; `a or b` only when `a` is
`false`. Both are `Bool`-typed.

---

### 7.5 Evaluation order

Unless short-circuiting applies (§7.4), expressions evaluate strictly
left to right:

* binary operators: left operand, then right operand;
* calls: the callee, then the arguments left to right;
* indexing `e[i]`: `e`, then `i`;
* member access `e.f`: `e`;
* list literals: elements left to right;
* map literals: each key then its value, pairs left to right;
* record literals: field values are evaluated in the **declaration
  order of the record type**, not the source order of the literal.

Statements run top to bottom; a module's top level runs once in
dependency order (§3, §8).

---

## 8. Modules

```
use_stmt := "use" ( IDENT | STRING ) "."
```

* `use Math.` imports the standard-library module `Math`.
* `use "helpers".` imports the sibling file `helpers.pooria` (a path relative
  to the importing file, `.pooria` optional).
* `use name.` also resolves to a package installed by `por install`
  (lock-pinned; see `docs/package-manager.md`).

Rules:

1. Imports are resolved at compile time; cyclic imports are an error.
2. A module's top level runs exactly once, before the importing program's
   top level continues (dependency order).
3. All top-level `let`/`fix`/`function`/`type`/`native` declarations of a
   module are exported and reachable as `Name.member`.
4. The importing module must `use` a name before referring to it; otherwise
   the name is unresolved.
5. Code inside an installed package may only import files within that
   package's directory: a quoted relative import that resolves outside
   `.pooria/packages/<name>/<version>/` is a compile error. Project code
   keeps free relative traversal.

```pooria
use Math.
print(Math.sqrt(2.0)).
```

---

## 9. Execution model

1. The compiler reads sources → lexes → parses to an AST → resolves symbols
   and types → lowers to POORIA's linear IR → emits bytecode (`.pbc`).
2. The bytecode file is verified before execution: magic (`POBC`),
   format version (images with any other version are rejected with a
   diagnostic, never executed), instruction structure and bounds, jump
   targets, and stack-depth agreement. There is no checksum in the 0.1
   format — integrity of `.pbc` files is the caller's/package manager's
   concern (SHA-256 where provided), not the loader's.
3. The VM initializes module global tables, runs module top levels in
   dependency order, then runs `main`.
4. The VM is a stack machine: one operand stack, call frames holding local
   slots, closures with captured cells, per-frame handler stacks.
5. Memory is managed by a mark-and-sweep garbage collector rooted at the VM
   stack, frames, globals and module table.

Memory behavior: values are immutable scalars (`Int`, `Num`, `Bool`, `Nil`)
or references (`Text`, `List`, `Map`, records, functions, cells, modules,
errors). There is no manual memory management; cycles are collected.

Implementation limits (0.1): to keep the recursive-descent front end and the
recursive analyzers off the C stack limit, a program is rejected with a
diagnostic — not a crash — when it exceeds any of: 12000 levels of
expression nesting while parsing, 16000 levels of expression nesting during
type analysis (e.g. very long `a+b+c+...` chains), or 10000 levels of block
nesting (`if`/`while`/function bodies). Generated code stays far below all
three; see `docs/ENGINEERING_AUDIT.md` for the measurements behind them.

Diagnostics: the parser reports up to 10 syntax errors per file — after a
failed statement it resynchronizes at that statement's terminating `.`
so later statements are reported too — then stops; semantic analysis,
which walks the recovered-or-failed parse, reports every error it finds.

---

## 10. Reserved for future versions (NOT in 0.1)

The following are deliberately out of scope for 0.1 and must not be claimed
as working: `finally` blocks, nullable types (`T?`), generic constraints/
traits, explicit call-site type arguments, generic anonymous functions,
operator overloading, methods on records, `import` renaming, the debugger
and a standalone language server (`por lsp`). See `ROADMAP.md`.
(Shipped and tested: `por fmt`, `por test`, `por lint`, `por doc`,
`por clean`, and the generic declarations of §5.9.)

---

## 11. Grammar summary (EBNF)

```
program      := { item }
item         := use_stmt | type_decl | func_decl | stmt
use_stmt     := "use" ( IDENT | STRING ) "."
type_decl    := "type" IDENT [ tparams ] "{" [ field { "," field } ] "}"
tparams      := "[" IDENT { "," IDENT } "]"
field        := IDENT "as" type
native_decl  := "native" IDENT "(" [ params ] ")" [ "as" type ] "."
func_decl    := "function" IDENT [ tparams ] "(" [ params ] ")" [ "as" type ] block "end"
params       := param { "," param }
param        := IDENT "as" type
type         := ( "Int" | "Num" | "Bool" | "Text" | "Void" | "Nil"
                | "Any" | "Func" | "Error" | IDENT )
                [ "[" type { "," type } "]" ]

block        := { stmt }
stmt         := let_decl | fix_decl | set_stmt | if_stmt | while_stmt
              | for_stmt | return_stmt | break_stmt | continue_stmt
              | raise_stmt | attempt_stmt | func_decl | expr_stmt
let_decl     := "let" IDENT [ "as" type ] "be" expr "."
fix_decl     := "fix" IDENT [ "as" type ] "be" expr "."
set_stmt     := "set" lvalue "to" expr "."
lvalue       := IDENT | postfix
if_stmt      := "if" expr "then" block { "else" "if" expr "then" block } [ "else" block ] "end"
while_stmt   := "while" expr "do" block "end"
for_stmt     := "for" IDENT "in" expr "do" block "end"
             |  "for" IDENT "from" expr "to" expr [ "by" expr ] "do" block "end"
return_stmt  := "return" [ expr ] "."
break_stmt   := "break" "."
continue_stmt:= "continue" "."
raise_stmt   := "raise" expr "."
attempt_stmt := "attempt" block "rescue" [ IDENT "as" type ] block "end"
expr_stmt    := expr "."

expr         := or_expr
or_expr      := and_expr { "or" and_expr }
and_expr     := not_expr { "and" not_expr }
not_expr     := "not" not_expr | cmp_expr
cmp_expr     := add_expr { ( "==" | "!=" | "<" | "<=" | ">" | ">=" ) add_expr }
add_expr     := mul_expr { ( "+" | "-" ) mul_expr }
mul_expr     := unary  { ( "*" | "/" | "%" ) unary }
unary        := "-" unary | postfix
postfix      := primary { "(" [ args ] ")" | "[" expr "]" | "." IDENT }
args         := expr { "," expr }
primary      := INT | FLOAT | STRING | "true" | "false" | "nil" | IDENT
              | "(" expr ")"
              | "[" [ expr { "," expr } ] "]"
              | "{" [ expr ":" expr { "," expr ":" expr } ] "}"
              | IDENT "{" [ IDENT ":" expr { "," expr ":" expr } ] "}"
              | "function" "(" [ params ] ")" [ "as" type ] block "end"
```


---

## 12. Standard library

The standard library is embedded from `lib/*.pooria` at build time and loaded
on demand: `use Math.` brings the module into scope, and its members are
reached **qualified** — `Math.sqrt(2.0)` (cross-module calls are always
qualified; a bare name resolves only within the same module or the
prelude). Natives raise catchable `Error` values (`fault` for bad
arguments and bounds, `io` for filesystem failures) — see §6.4.

### 12.1 Math

`sqrt sin cos tan exp log pow atan2` (`log` is the **natural** logarithm),
`abs` (`Num`; `iabs` for `Int`), `min max clamp` (`Num`), `sign` (`Int`:
-1/0/1), `floor ceil round trunc` (`Num` → `Int`), `min_num max_num
abs_num` (native spellings of the `Num` operations).

### 12.2 Strings

`length slice find contains replace split upper lower trim starts_with
ends_with join repeat reverse capitalize count`.

Edge semantics (all covered by tests):

- Indices and lengths are in **code points**, not bytes.
- `slice(t, from, to)` clamps: `from < 0` → 0, `to > len` → len,
  `to < from` → empty string.
- `find` returns a code-point index, `-1` when absent; empty needle → 0.
- `replace` with an empty pattern returns the text unchanged.
- `split(t, "")` splits into single code points; other splits keep empty
  fields.
- `count(t, sub)` counts **non-overlapping** occurrences and returns 0 for
  an empty `sub` (it never hangs on it).
- `repeat` guards: negative count, count > 10⁷, or result > 10⁸ bytes
  raise `fault`.

### 12.3 Collections

`push pop insert remove_at index_of contains keys values has remove
reverse concat sort sum map_list filter reduce any all` over `List`/`Map`,
plus the comparison natives `cmp` and `eq` (total ordering across types).

- `sort` is a stable-for-scalars in-place insertion sort: it mutates and
  returns the same list; `cmp` orders mixed element types deterministically.
- `insert`/`remove_at` raise `fault` on out-of-range indices.
- `push` and `insert` type-check their value argument against the
  caller's list element type at compile time (`push(ints, "x")` where
  `ints` is `List[Int]` is a compile error). The value of an argument
  passed to `push`/`insert` for a `List[Num]` widens `Int → Num`.
- `map_list filter reduce any all` take a typed anonymous function
  (`function(x as Int) as Int … end`).
- `sum` is `List[Int]` → `Int`; empty list → 0.

### 12.4 IO

`line()` reads a line from stdin; `die(msg)` prints `error: msg` and
exits with status 1.

### 12.5 Files

`read write append exists remove mkdir is_file is_dir list read_lines`
`size mtime copy move rmdir remove_all join normalize temp_file temp_dir`
`cwd is_symlink env set_env env_or`.

All paths are `Text`. `read`/`write`/`append`/`remove` raise `io` errors
on failure (catchable with `attempt`/`rescue`); `exists` returns `false`
rather than raising. `read_lines` splits on `\n`.

- `size` is the byte length of a regular file; `mtime` is the
  modification time in epoch seconds. Both fault (kind `fs`) when the
  file is missing or not a regular file.
- `copy` streams through a sibling temporary file and renames it into
  place; `move` is a rename; `rmdir` removes an *empty* directory;
  `remove_all` removes a tree recursively without following symlinks.
- `join(a, b)` appends with a single `/`; `normalize` is purely
  lexical: it collapses `//`, `.` and `..`, converts `\` to `/` on
  Windows, and does **not** resolve symlinks. `""` and `"."` normalize
  to `"."`.
- `temp_file`/`temp_dir` create private entries under `$TMPDIR`
  (Windows: `%TEMP%`/`%TMP%`, else the working directory); the caller
  owns them and must clean them up.
- `cwd` is the process working directory. `is_symlink` is always
  `false` on Windows (the platform layer documents no symlink support).
- `env(name)` returns the value or `""`; `env_or(name, fallback)`
  returns the fallback when unset; `set_env` updates the process
  environment (names containing `=` are ignored). Faults use kind
  `fs`.

**Advisory locks.**

```
Files.lock(path as Text, timeout_ms as Int) as Bool
Files.unlock(path as Text) as Bool
```

- `lock` creates the file if needed and takes an **exclusive**
  OS-level lock (`fcntl` write lock on POSIX, `LockFileEx` on
  Windows), retrying every 10 ms up to `timeout_ms` (0 = one try).
  Returns `true` when held; re-locking the same path in the same
  process is an idempotent `true`; `false` on timeout/failure.
- `unlock` releases this process's lock (`true`), or returns
  `false` when the path is not held by this process.
- Lock files are **never deleted** on unlock (deleting a lock file
  another process holds is a race). Do not open/close lock files
  yourself while a lock is held: POSIX releases `fcntl` locks when
  any file descriptor to that file is closed in the process.
- Cross-process exclusive; not a queue/fairness guarantee (a waiter
  may lose races - callers must tolerate `false` and retry).
- Max 64 held locks per process.


### 12.6 Time

`now()` wall-clock milliseconds (`Int`), `clock()` **monotonic** seconds
(`Num`), `elapsed(start)` seconds since a `clock()` reading, `sleep(ms)`
(rejects negative values), `date()` a `Map` of local time: `year, month
(1-12), day, hour, minute, second, weekday (0 = Sunday)`.

### 12.7 Conversion

`expect_int expect_num expect_text expect_bool expect_list expect_map`
(`use Conversion.`) — explicit, checked conversions from `Any` into a
concrete type. POORIA never flows `Any` into a concrete type implicitly
(§5.3); these functions perform the conversion at runtime. Each returns
the value when it has the required type (`expect_num` also accepts `Int`
and widens it; `expect_list` / `expect_map` return the *same* object,
typed `List[Any]` / `Map[Any, Any]`, without copying; `expect_func`
accepts closures and native functions and returns them as `Func`) and
otherwise raises a catchable `fault` naming the actual type, e.g.
`expected Int, got Text`.

---

### 12.8 JSON

`use JSON.` — parse and serialize JSON (the reader/writer is the same
depth-limited, strict implementation that backs manifests and registry
metadata; it is fuzz-tested).

- `parse(text as Text) as Any` — JSON value → POORIA value: `null` →
  `nil`, `true`/`false` → `Bool`, numbers → `Int` when integral within
  ±9·10¹⁵ (else `Num`), strings → `Text` (UTF-8, `\uXXXX` and
  surrogate pairs decoded), arrays → `List`, objects → `Map[Text, …]`
  with insertion-deduplicated keys. Invalid input raises a catchable
  `fault` with kind `"json"`; nesting deeper than 64 is rejected.
- `stringify(value as Any) as Text` — POORIA value → JSON text:
  `nil`/`Bool`/`Int`/`Num`/`Text`/`List`/`Map`/records (field names as
  keys). Map keys are rendered as text (`Text` as-is; `Int`, `Bool`,
  `Nil`, `Num` in their JSON spelling — parsing always yields `Text`
  keys). Functions, errors, modules and iterators are not
  representable, and structures nested deeper than 64 levels (which
  includes cyclic lists) raise `fault` with kind `"json"`. Compact
  output, no trailing newline.
- `stringify_pretty(value as Any) as Text` — same, 2-space indented,
  no trailing newline.
- `valid(text as Text) as Bool` — `true` when `text` parses; never
  faults on `Text` input.

Dynamic access: a parsed value is `Any`; index it (`d["key"]` yields
`Any`, §5.5) or narrow it with `Conversion.expect_map` / `expect_list` /
`expect_int` … before use in typed positions.

---

### 12.9 Networking (`Net`, `HTTP`)

### TCP sockets (`use Net.`)

`Net` exposes blocking TCP primitives. Sockets are opaque positive
`Int` handles; every operation validates the handle through the OS, so
a closed or foreign handle raises a fault instead of touching an
unrelated descriptor.

```
Net.tcp_listen(host as Text, port as Int, backlog as Int) as Int
Net.tcp_connect(host as Text, port as Int, timeout_ms as Int) as Int
Net.tcp_accept(server as Int, timeout_ms as Int) as Int
Net.tcp_send(sock as Int, data as Text) as Int
Net.tcp_recv(sock as Int, max_bytes as Int, timeout_ms as Int) as Text
Net.tcp_close(sock as Int) as Bool
Net.tcp_set_timeout(sock as Int, timeout_ms as Int) as Bool
Net.tcp_local_port(sock as Int) as Int
```

- Timeouts are milliseconds; `timeout_ms <= 0` waits indefinitely.
  `accept` and `recv` report a timeout as a fault (kind `net`).
- `port` 0 on `listen` binds an ephemeral port; read it back with
  `tcp_local_port`.
- `tcp_send` returns the number of bytes sent (the UTF-8 byte length
  of `data`); `tcp_recv` returns up to `max_bytes` bytes (1..16 MiB) as
  `Text`, and `""` with no fault means the peer closed the connection.
- Failures raise catchable faults with kind `net`.
- The API is synchronous: a single-threaded program cannot serve and
  connect concurrently on one thread. Concurrency support is a staged,
  documented foundation (see `docs/ASYNC_RUNTIME.md`); this module
  makes no async claims.
- Implemented with POSIX sockets on Linux/macOS and winsock on Windows
  (MSYS2). DNS resolution uses `getaddrinfo`.

### HTTP client (`use HTTP.`)

```
HTTP.http_request(method as Text, url as Text,
                  headers as Map[Any, Any], body as Text,
                  timeout_ms as Int) as Map[Any, Any]
HTTP.get(url as Text) as Map[Any, Any]
HTTP.post(url as Text, body as Text) as Map[Any, Any]
HTTP.put(url as Text, body as Text) as Map[Any, Any]
HTTP.delete(url as Text) as Map[Any, Any]
```

- The result map has `"status"` (`Int`), `"body"` (`Text`) and
  `"headers"` (`Map[Text, Text]`, header names lowercased for
  case-insensitive lookup).
- Only `http://`, `https://` and `file://` (or a plain local path) are
  accepted; any other scheme raises a fault with kind `http` instead of
  being treated as a filesystem path.
- `http(s)` requires the system `curl` in `PATH`; the command is built
  as an argv vector (never through a shell), the same transport the
  package manager uses. `file://` and local paths are read directly and
  report status 200 with no headers.
- Redirects are followed. HTTP 4xx/5xx responses are returned normally
  (read `status`); transport failures raise kind `http`.
- `timeout_ms` applies to the whole request; for `http(s)` it is
  rounded up to whole seconds (curl granularity), and `0` selects the
  library default (30 s). Response bodies are capped at 64 MiB by
  default. For `file://` the timeout does not apply.

### 12.10 Binary (`use Binary.`)

`Binary` provides byte buffers, random-access binary files,
fixed-width integer and floating-point encoding with explicit byte
order, checksums, and hex conversion.

**Byte values.** Binary data is a `List[Int]` whose elements are all
in `0..255`. Every boundary validates this: passing a non-`Int`, a
negative value, or a value above 255 raises a catchable fault naming
the offending element. No API ever exposes raw memory.

**File handles.** `Binary.open(path, mode)` returns an opaque `Int`
handle. `mode` is one of:

| Mode | Semantics |
|---|---|
| `"read"` | open existing file for reading only |
| `"write"` | create or truncate, then read/write |
| `"append"` | create if missing; **all** writes go to the end |
| `"update"` | create if missing without truncating; read/write |

Every operation validates the handle: a closed, unknown, or
wrong-permission handle raises a catchable fault (`invalid handle`,
`not open for reading`, `not open for writing`) — it never crashes
and never touches freed memory. Opening a nonexistent file for
`"read"` raises `io`. `mode` outside the four names is a fault.

**Operations.** `size` (bytes, flushed first), `tell`, `seek(h, off,
whence)` with `whence` `"start" | "current" | "end"` (negative
absolute offsets are rejected), `read(h, n)` (up to `n` from the
current position; fewer at EOF, empty at EOF), `read_at(h, off, n)`
and `write_at(h, off, bytes)` which **preserve** the current
position, `write(h, bytes)` (returns bytes written; a partial write
faults), `truncate(h, size)` (grows with zero bytes; the position is
clamped), `flush` (stdio buffer to OS) and `sync` (flush plus
`fsync`/`_commit` — durable on supported filesystems).

**Bounds.** Reads are limited to 4 MiB per call and writes to 64 MiB
per call; larger requests fault instead of allocating. Handles are
limited to 64 simultaneously open files.

**Encoding.** `encode_int(value, width, signed, little)` — `width` is
1, 2, 4 or 8 bytes; `signed` selects two's-complement interpretation;
`little` selects little-endian (`false` = big-endian). Values that do
not fit the requested width fault (no silent truncation). Unsigned
width-8 values are limited to `0..2^63-1` because `Int` is signed
64-bit. `decode_int(data, offset, width, signed, little)` reads
exactly `width` bytes at `offset` and faults if the buffer is too
small or (unsigned, width 8) if the value exceeds `Int`'s range.
`encode_float(value, width, little)` / `decode_float(...)` — `width`
4 (`f32`) or 8 (`f64`), IEEE 754; `f32` conversion follows IEEE
rounding (precision and range may be lost — this is documented
behavior, not truncation of the byte stream). Byte order is always
explicit; host order is never assumed.

**Checksums.** `crc32(data)` is CRC-32 (IEEE 802.3, reflected, poly
`0xEDB88320`); `crc32(str_bytes("123456789"))` is `3421780262`
(`0xCBF43926`). CRC-32 detects accidental corruption; it is **not**
an authentication mechanism.

**Text and hex.** `str_bytes(text)` returns the UTF-8 bytes;
`bytes_str(data)` decodes strictly (faults on invalid UTF-8, overlong
forms, surrogates, or code points above U+10FFFF);
`to_hex(data)` produces lowercase hex; `from_hex(text)` requires even
length and hex digits only (faults otherwise).

**Buffers.** Byte buffers are ordinary `List[Int]` values whose
elements are all in `0..255` (the design trade-off: POORIA has no
separate opaque `Bytes` type — a managed list reuses the existing
GC, indexing and equality semantics with zero new syntax; the cost
is 16 bytes of `Value` per byte, which is acceptable at the bounded
sizes below and documented rather than hidden). Operations:

| Function | Semantics |
|---|---|
| `zeros(n)` | new buffer of `n` zero bytes (`n` in 0..16 Mi) |
| `append(b, byte)` | validates `byte` 0..255, appends in place, returns `b` |
| `slice(b, at, count)` | copy of a range; out-of-range faults (no wrap) |
| `concat(a, b)` | new buffer; result capped at 16 Mi |
| `copy(b)` | deep copy |
| `equal(a, b)` | byte-wise equality (both sides fully validated) |
| `compare(a, b)` | lexicographic −1/0/1; shorter is less on a common prefix |

Every operation validates that its inputs are byte lists; a non-byte
element faults naming the index. Buffers never expose pointers,
never alias unsafely (`copy`/`slice`/`concat` return fresh lists),
and are ordinary GC-managed objects.

**Not in 0.1.** File locking (advisory locks are platform-specific
and deferred), memory-mapped I/O, scatter/gather writes, and
unsigned integers wider than `Int`.

### 12.11 Encoding (`use Encoding.`)

Codec module for text/bytes boundaries. Hex is re-exported here for
discoverability; it also remains at `Binary.to_hex` / `Binary.from_hex`
(identical semantics, spec 12.10).

- `base64_encode(data)` — RFC 4648 with `=` padding, lowercase
  output not applicable (standard alphabet `A-Za-z0-9+/`).
- `base64_decode(text)` — **strict and canonical**: length must be a
  multiple of 4, only alphabet characters, `=` only in the final
  position (at most two), and surviving trailing bits must be zero.
  Any violation raises a catchable fault naming the reason — no
  lenient acceptance, no silent truncation. Decoding is
  binary-safe (the result may contain any byte 0..255).
- `hex_encode(data)` / `hex_decode(text)` — lowercase hex, strict
  (even length, hex digits only).

**Not in 0.1.** URL-safe base64 variants, Base32, compression, and
any cryptographic hashing (see `docs/DATABASE_CONNECTIVITY.md` for
the crypto position: no invented algorithms).

### 12.12 Web framework (`use Web.`)

An HTTP/1.1 server framework over `Net` sockets. An application is a
`Map` built with `Web.app()` holding routes, middleware, static
mounts and config; handlers are functions `Request -> Map` (response
map) built with the helpers below.

**Request** (record, imported unqualified after `use Web.`):

| field | type | meaning |
|---|---|---|
| `method` | `Text` | request method as received |
| `path` | `Text` | percent-decoded path (always starts `/`) |
| `query` | `Map[Text, Text]` | decoded query parameters (`+` = space, last duplicate wins) |
| `params` | `Map[Text, Text]` | path parameters (`:name` segments) |
| `headers` | `Map[Text, Text]` | header names lowercased |
| `body` | `Text` | body trimmed to `Content-Length` |

**Application API:**

```
Web.app() as Map
Web.get/post/put/patch/del(app, pattern, handler) as Map
Web.middleware(app, mw) as Map        # mw(req, next) -> response
Web.mount_static(app, prefix, dir) as Map
Web.serve(app, host, port) as Void    # blocks; prints the bound port
Web.match_route(app, path, method)   # exact method wins; else first
                                    # path match carries "allow" (405)
```

- Routing matches percent-decoded segments in registration order;
  `:name` segments capture into `params`; trailing slashes are
  ignored. A path match with the wrong method yields **405** with an
  `Allow` header; no match falls through to static mounts, then 404.
- Responses: `response/text/html/json/redirect/not_found/
  bad_request/internal_error/add_header/cors` helpers. Handlers MUST
  return a response map (`{"status": Int, "headers": Map, "body":
  Text}`); anything else becomes a 500.
- Middleware run in registration order around the matched handler;
  `next(req)` continues the chain. `Web.cors(origin)` answers
  `OPTIONS` preflights (204) and adds CORS headers otherwise.
- Parsing utilities are exported for tests: `parse_request`,
  `parse_query`, `percent_decode`, `split_path`, `format_response`.
  Malformed requests produce 400 (413/431 for size limits, 408 on
  read timeout); handler faults become 500 and never crash the
  server.
- Limits (configurable in `app()["config"]`): header block 16 KiB,
  body 1 MiB defaults. `Content-Length` accounting is in BYTES.
- `Transfer-Encoding` is rejected (no chunked); no keep-alive
  (every response sends `Connection: close`); no TLS in 0.1 —
  terminate TLS at a reverse proxy. One request is served at a time
  per process; this is a correctness-first framework for tools and
  services, not a high-concurrency server.
- Routing caveat: a literal `%2F` stays inside its segment (segments
  are decoded after splitting).

**Not in 0.1.** WebSockets, HTTP/2, streaming request bodies,
keep-alive, server-side sessions/cookies helpers, templating.

### 12.13 JSON API layer (`use API.`)

Envelope and validation helpers over `Web` (§12.12):

```
API.ok(data) / API.created(data) / API.no_content()
API.fail(status, code, message)      # generic error envelope
API.bad_request/unauthorized/forbidden/not_found/conflict/
    server_error(message)
API.body_json(req) as Any            # "" body -> {}; bad JSON faults (kind "json")
API.body_object(req) as Map          # non-object raises "API: ..."
API.body_array(req) as List[Any]     # non-array raises "API: ..."
API.path_param(req, name) as Text    # missing raises "API: ..."
API.query_int(req, name, fallback)   # missing/invalid -> fallback (lenient)
API.missing_fields(obj, fields)      # absent-or-null names; never raises
API.require(cond, message)           # raise "API: ..." unless cond
API.errors()                         # FIRST middleware (see below)
```

- Envelopes: success `{"ok": true, "data": ...}`, error
  `{"ok": false, "error": {"code": "...", "message": "..."}}`.
- `API.errors()` converts JSON parse faults (kind `json`) and this
  module's `"API: "`-prefixed validation faults into **400**
  envelopes; all other faults are re-raised and become 500s via
  `Web`. Register it first: `Web.middleware(a, API.errors())`.
- The `"API: "` prefix is the module's error channel (POORIA
  `raise "text"` always produces kind `error`; kinds cannot be set
  from library code) - it is part of this section's contract.

**Not in 0.1.** Authentication/authorization primitives, pagination
helpers, content negotiation, OpenAPI generation.

### 12.14 Database (`use DB.`)

A persistent key-value store implemented in POORIA on the page/WAL
format documented in `examples/database-readiness/README.md` and
summarized in `lib/DB.pooria`. Storage readiness - not a DBMS.

```
DB.open(path as Text) as Db        # create-or-recover; locks path+".lock"
DB.close(db as Db) as Void         # flush, release lock
DB.put(db, key, val) as Bool       # val: List[Int] bytes
DB.get(db, key) as List[Any]       # [1, value] | [0, []] | [-1, []] corrupt
DB.delete(db, key) as Bool
DB.keys(db) as List[Any]           # every key, sorted (committed index;
                                   # in-transaction puts not yet visible)
DB.begin/commit/rollback(db) as Void
DB.integrity(db) as List[Any]      # [ok_pages, bad_pages]
DB.last_recovery as Int            # page images replayed by the last open()
DB.make_record/record_ok/record_value   # record format v1 helpers
```

- **Process safety**: `open` takes an exclusive `Files.lock`
  (§12.5) on `path + ".lock"` with a 2 s timeout and raises
  `"DB: database is locked by another process: ..."` on failure; a
  second `open` of the same path in one process raises
  `"DB: already open in this process: ..."`. `close` releases both.
  Concurrent writers are rejected, never queued.
- **Transactions**: `begin` starts a transaction; uncommitted page
  images live in memory; `commit` makes the WAL durable first, then
  applies the index, then writes pages durably (redo order);
  `rollback` discards them. Calls outside a transaction raise.
- **Update/delete**: both rebuild the affected page (§12.14 page
  format) and re-point the index entries of every record the
  rebuild moves, so sibling keys on the same page stay reachable.
- **Recovery**: `open` replays committed WAL images (idempotent
  redo), truncates a torn tail, and checkpoints the log to empty;
  the replayed count is exposed as `DB.last_recovery`.
- **Records (format v1)**: `[version u8=1][klen u16][vlen u16]
  [key][value][crc32]`. `record_ok` rejects unknown versions,
  length mismatches and CRC failures; `get` on a corrupt record
  returns `[-1, []]` - never a partial value.
- **Limits**: page 4096 B; keys/values sized to fit a page; 64-bucket
  hash index; single writer; no queries, secondary indexes,
  compaction, replication or fairness guarantees on lock waits.
- Non-transactional `put` writes pages directly (no WAL redo path).

**Not in 0.1.** SQL, cursors/scan API, TTL, backups, multi-writer
concurrency.

## 13. Compatibility policy

**Before 1.0.** POORIA is pre-1.0: syntax, semantics, the standard
library and the CLI may change between releases, but every change must:

1. update this specification in the same change,
2. ship updated tests and examples,
3. be listed in the changelog (once `CHANGELOG.md` exists), and
4. never change silently — `por check` / `por test` must surface it.

**At 1.0** the following freeze for the 1.x series:

* the lexical and grammatical rules of §2–§7 and §11 (new keywords are
  added only when they cannot break existing programs, or are introduced
  with a major version),
* the type system and compatibility rules of §5,
* the execution model of §9,
* the standard-library contracts of §12: signatures may be *added*;
  existing signatures and documented behavior change only via
  deprecation.

**Bytecode.** `.pbc` images carry a format version (`POBC`, version 1 in
0.1). A loader never executes an image whose version it does not
recognize — it rejects it with a diagnostic. Cross-version bytecode
compatibility is therefore explicit, never assumed.

**Deprecation after 1.0.** Anything removed or renamed is deprecated for
at least one minor release, with a working diagnostic, before removal.

**Platforms.** "Supported" means green in CI for that platform — nothing
more (see `docs/IMPLEMENTATION_STATUS.md` §3).

**Tooling.** `por fmt` output is covered by the idempotency guarantee
(formatting twice is stable) but is not itself frozen before 1.0: layout
may improve as long as comments and semantics are preserved.
