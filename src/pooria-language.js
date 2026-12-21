import { StreamLanguage, HighlightStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { autocompletion, snippetCompletion } from '@codemirror/autocomplete';

const declarations = new Set(['use','type','function','native','as','let','fix','be','set','to']);
const controls = new Set(['if','then','else','while','do','for','in','from','by','return','break','continue','raise','attempt','rescue','end']);
const logical = new Set(['and','or','not']);
const builtins = new Set(['print','input','len','type_of','to_text','to_int','to_num']);
const types = new Set(['Int','Num','Bool','Text','Void','Nil','Any','Func','Error','List','Map']);
const constants = new Set(['true','false','nil']);
const keywords = new Set([...declarations,...controls,...logical]);

export const pooriaLanguage = StreamLanguage.define({
  name: 'pooria',
  startState: () => ({ inString: false }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    if (stream.sol() && stream.match(/\s*#/)) { stream.skipToEnd(); return 'comment'; }
    if (stream.peek() === '#') { stream.skipToEnd(); return 'comment'; }
    if (state.inString) {
      while (!stream.eol()) {
        if (stream.match(/\\(?:[ntr\\"])/)) return 'escape';
        if (stream.next() === '"') { state.inString = false; break; }
      }
      return 'string';
    }
    if (stream.eat('"')) { state.inString = true; return 'string'; }
    if (stream.match(/0[xX][\da-fA-F](?:[\da-fA-F_]*[\da-fA-F])?/)) return 'number';
    if (stream.match(/\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?/)) return 'number';
    if (stream.match(/[A-Za-z_][A-Za-z0-9_]*/)) {
      const word = stream.current();
      if (constants.has(word)) return 'constant';
      if (types.has(word)) return 'typeName';
      if (declarations.has(word)) return 'keyword';
      if (controls.has(word) || logical.has(word)) return 'keyword';
      if (builtins.has(word)) return 'keyword';
      return 'variableName';
    }
    if (stream.match(/(?:==|!=|<=|>=|->|[=<>+*/%!-])/)) return 'operator';
    if (stream.match(/[()[\]{},:.]/)) return 'punctuation';
    stream.next();
    return null;
  },
  languageData: {
    commentTokens: { line: '#' },
    indentOnInput: /^\s*end\b/,
    closeBrackets: { brackets: ['(', '[', '{', '"'] }
  }
});

export const pooriaHighlight = HighlightStyle.define([
  { tag: t.keyword, class: 'cm-pooria-keyword' },
  { tag: t.controlKeyword, class: 'cm-pooria-control' },
  { tag: t.string, class: 'cm-pooria-string' },
  { tag: t.escape, class: 'cm-pooria-constant' },
  { tag: t.number, class: 'cm-pooria-number' },
  { tag: t.comment, class: 'cm-pooria-comment' },
  { tag: t.typeName, class: 'cm-pooria-type' },
  { tag: t.operator, class: 'cm-pooria-operator' },
  { tag: t.punctuation, class: 'cm-pooria-punctuation' },
  { tag: t.bool, class: 'cm-pooria-constant' },
]);

const snippets = [
  snippetCompletion('let ${name} be ${value}.', { label: 'let', detail: 'mutable binding', type: 'keyword' }),
  snippetCompletion('fix ${NAME} be ${value}.', { label: 'fix', detail: 'immutable binding', type: 'keyword' }),
  snippetCompletion('function ${name}(${value} as Int) as Int\n  return ${value}.\nend', { label: 'function', detail: 'function declaration', type: 'keyword' }),
  snippetCompletion('if ${condition} then\n  ${}\nend', { label: 'if', detail: 'if / then / end', type: 'keyword' }),
  snippetCompletion('for ${item} in ${items} do\n  ${}\nend', { label: 'for', detail: 'for-in loop', type: 'keyword' }),
  snippetCompletion('while ${condition} do\n  ${}\nend', { label: 'while', detail: 'while loop', type: 'keyword' }),
  ...[...declarations,...controls,...logical].map(label => ({ label, type: 'keyword' })),
  ...[...builtins].map(label => ({ label, type: 'function', detail: 'POORIA prelude' })),
  ...[...types].map(label => ({ label, type: 'type' })),
  ...['Math','Strings','Collections','IO','Files','Time','JSON','Binary','Encoding','Net','HTTP'].map(label => ({ label, type: 'module', detail: 'standard library' }))
];

export function pooriaCompletions(context) {
  const word = context.matchBefore(/[A-Za-z_][\w]*/);
  if (!word && !context.explicit) return null;
  const source = context.state.doc.toString();
  const identifiers = [...source.matchAll(/\b(?:let|fix|function|type)\s+([A-Za-z_]\w*)/g)].map(match => ({ label: match[1], type: 'variable' }));
  return { from: word ? word.from : context.pos, options: [...identifiers,...snippets], validFor: /^[\w]*$/ };
}

export const completionExtension = autocompletion({ override: [pooriaCompletions], activateOnTyping: true, maxRenderedOptions: 14 });
