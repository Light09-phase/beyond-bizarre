export interface NavItem {
  id: string;
  label: string;
  sub: string;
  blurb: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'combat', label: 'Mechanics', sub: 'Combat · mobility · progression', blurb: 'Every strike, step and clash: how the fighting actually works.' },
  { id: 'abilities', label: 'Abilities', sub: 'Stands · specs · weapons', blurb: 'Browse every Stand and see its stats, passives and moves.' },
  { id: 'background', label: 'Background', sub: 'The world behind it', blurb: 'Where Beyond Bizarre comes from and how it all fits together.' },
  { id: 'news', label: 'News & Updates', sub: 'What changed', blurb: 'See what changed in the latest update.' },
  { id: 'developers', label: 'Developers', sub: 'The team', blurb: 'Meet the team building Beyond Bizarre.' },
];

export const TAB_LABELS: Record<string, string> = {
  homepage: 'Menu',
  ...Object.fromEntries(NAV_ITEMS.map((n) => [n.id, n.label])),
};
