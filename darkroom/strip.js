import { PRINT, VIEW } from './config.js';

export function makeStrip(element, select) {
  let zones = VIEW.zones.map(() => []);
  let current;
  let sequence = [];
  const buttons = VIEW.zones.map((label, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'zone';
    button.textContent = label;
    const tone = (i / (VIEW.zones.length - 1)) ** PRINT.paperGamma;
    const rgb = PRINT.safelight.map(channel => Math.round(255 * channel * tone));
    button.style.setProperty('--swatch', 'rgb(' + rgb.join(',') + ')');
    button.addEventListener('click', () => {
      const choices = zones[i];
      const index = choices.findIndex(series => series.id === current);
      select(choices[(index + 1) % choices.length]);
    });
    element.append(button);
    return button;
  });
  function update() {
    buttons.forEach((button, i) => {
      const choices = zones[i];
      const label = ['Zone ' + VIEW.zones[i], ...choices.map(series => series.title)].join(' · ');
      button.title = label;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(choices.some(series => series.id === current)));
      button.disabled = choices.length === 0;
    });
  }
  update();
  return {
    populate(ranked) {
      zones = ranked;
      sequence = ranked.flat();
      update();
    },
    highlight(id) { current = id; update(); },
    move(direction) {
      if (!sequence.length) return;
      const position = sequence.findIndex(series => series.id === current);
      select(sequence[(position + direction + sequence.length) % sequence.length]);
    }
  };
}
