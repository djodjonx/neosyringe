/**
 * The syntax colours of the code surface (DESIGN.md, "Code surface"), as a Shiki theme: the same dark glass in both
 * themes, so one theme and no light / dark pair. The hex values are the tokens --surf, --code-ink, --com, --kw, --str,
 * --num, --typ and --err-ink.
 */
export const codeTheme = {
  name: 'neo-code',
  type: 'dark' as const,
  colors: {
    'editor.background': '#0b1a22',
    'editor.foreground': '#dcecef',
  },
  tokenColors: [
    { scope: ['comment', 'punctuation.definition.comment'], settings: { foreground: '#86a2ac', fontStyle: 'italic' } },
    { scope: ['keyword', 'storage', 'storage.type', 'storage.modifier', 'keyword.operator.new', 'keyword.control'], settings: { foreground: '#67e8f9' } },
    { scope: ['string', 'string.quoted', 'string.template', 'punctuation.definition.string'], settings: { foreground: '#fdba74' } },
    { scope: ['constant.numeric', 'constant.language', 'constant.character.escape'], settings: { foreground: '#fdba74' } },
    {
      scope: ['entity.name.type', 'entity.name.class', 'support.type', 'support.class', 'entity.other.inherited-class', 'meta.type.annotation'],
      settings: { foreground: '#99f6e4' },
    },
    { scope: ['invalid', 'message.error'], settings: { foreground: '#fecdd3' } },
  ],
}
