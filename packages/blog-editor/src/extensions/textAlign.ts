import { Extension } from '@tiptap/core';

export type TextAlignment = 'left' | 'center' | 'right' | 'justify';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textAlign: {
      setTextAlign: (alignment: TextAlignment) => ReturnType;
      unsetTextAlign: () => ReturnType;
    };
  }
}

const ALIGNABLE_TYPES = ['heading', 'paragraph', 'blockquote'];
const VALID_ALIGNMENTS: TextAlignment[] = ['left', 'center', 'right', 'justify'];

export const TextAlign = Extension.create({
  name: 'textAlign',

  addGlobalAttributes() {
    return [
      {
        types: ALIGNABLE_TYPES,
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) => {
              const align = (element as HTMLElement).style?.textAlign as TextAlignment | undefined;
              return align && VALID_ALIGNMENTS.includes(align) ? align : null;
            },
            renderHTML: (attributes) => {
              if (!attributes.textAlign) {
                return {};
              }
              return {
                style: `text-align: ${attributes.textAlign}`,
              };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setTextAlign:
        (alignment: TextAlignment) =>
        ({ commands }) => {
          if (!VALID_ALIGNMENTS.includes(alignment)) {
            return false;
          }
          let applied = false;
          for (const type of ALIGNABLE_TYPES) {
            if (commands.updateAttributes(type, { textAlign: alignment })) {
              applied = true;
            }
          }
          return applied;
        },
      unsetTextAlign:
        () =>
        ({ commands }) => {
          let applied = false;
          for (const type of ALIGNABLE_TYPES) {
            if (commands.resetAttributes(type, 'textAlign')) {
              applied = true;
            }
          }
          return applied;
        },
    };
  },
});
