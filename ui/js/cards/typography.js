export const TITLE_LEVELS = ['h1', 'h2', 'h3'];
export const TEXT_ALIGNMENTS = {
  left: 'Alinhar à esquerda',
  center: 'Centralizar',
  right: 'Alinhar à direita',
};

export const titleLevel = (card) => TITLE_LEVELS.includes(card.props.level) ? card.props.level : 'h2';
export const supportsTextAlign = (card) => ['title', 'text', 'note', 'frame', 'quote'].includes(card.type);
export const textAlign = (card) => Object.hasOwn(TEXT_ALIGNMENTS, card.props.align)
  ? card.props.align : card.type === 'text' ? 'center' : 'left';
