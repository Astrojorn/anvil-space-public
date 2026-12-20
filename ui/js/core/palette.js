export const themeColors = [
  ['', 'Sem cor'], ['red', 'Vermelho'], ['orange', 'Laranja'], ['yellow', 'Amarelo'],
  ['green', 'Verde'], ['teal', 'Turquesa'], ['blue', 'Azul'], ['purple', 'Roxo'], ['pink', 'Rosa'],
];

export const isThemeColor = (value) => themeColors.some(([key]) => key === value);
