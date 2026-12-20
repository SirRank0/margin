/**
 * User-visible changes to the site, newest first.
 * Add an entry here whenever a change is something a player would notice
 * (a new section, a different number, a clearer explanation). Skip typo
 * fixes and internal refactors. Dates are calendar dates in America/Chicago.
 * When the change has a pull request, set `link` to that GitHub PR URL.
 */
export type ChangelogEntry = {
  date: string;
  text: string;
  link?: string;
};

export const changelog: ChangelogEntry[] = [
  {
    date: "2026-12-20",
    text: "The Build editor now works like Deadlock's in-game editor: drag categories to reorder them, drag their right edge to resize them, drag items within or between categories, remove items with the hover X, pick Imbue abilities from the star menu, edit item notes from the speech bubble, remove ability order steps with X, and filters on All Items dim items that don't match. Clicking a shop item adds it to the selected category, and items already in the build show an "Already in Build" banner.",
  },
  {
    date: "2026-12-20",
    text: "The Build editor now matches Deadlock's in-game shop and build screen (dark sidebar, six vertical tabs, catalog sheets, torn-paper tooltips, and an interactive 32-point ability order editor), and exported build codes now include a build ID so the game accepts them.",
    link: "https://github.com/SirRank0/margin/pull/35",
  },
  {
    date: "2026-11-29",
    text: "Win rates, comps, and ability orders now use games since the November 26, 2026 patch. The daily update will move to the next big balance patch on its own.",
    link: "https://github.com/SirRank0/margin/pull/32",
  },
  {
    date: "2026-11-28",
    text: "The site now starts faster. Ability order data loads when you open that tab, instead of coming down with the rest of the page.",
    link: "https://github.com/SirRank0/margin/pull/31",
  },
  {
    date: "2026-11-19",
    text: "A new Heatmap tab shows where heroes kill and die in ranked games from the last 30 days. You can look at all heroes or one hero, and switch between kills, deaths, and the kill/death ratio. Spots with only a handful of fights are hidden on the ratio view.",
    link: "https://github.com/SirRank0/margin/pull/28",
  },
  {
    date: "2026-11-12",
    text: "Read a screenshot now recognizes heroes by their picture on the in-game top bar, the pause-screen player list, and the scoreboard. A picture it is not sure about, such as a skin that changes the look, is left for you to pick, and an empty seat stays empty.",
    link: "https://github.com/SirRank0/margin/pull/26",
  },
  {
    date: "2026-11-12",
    text: "Reading a screenshot can recognize The Doorman from the name 'Doorman', and portrait icons load correctly on the live site.",
    link: "https://github.com/SirRank0/margin/pull/23",
  },
  {
    date: "2026-11-11",
    text: "Matches with no recorded winner are no longer counted as losses in matchup and street records.",
    link: "https://github.com/SirRank0/margin/pull/19",
  },
  {
    date: "2026-11-11",
    text: "The Comp odds explainer now matches how ability order actually works, and The Doorman is named the same way on every tab.",
    link: "https://github.com/SirRank0/margin/pull/17",
  },
  {
    date: "2026-11-11",
    text: "Hero cards now show the model win rate the chance uses, then the raw record, and mark small samples instead of leading with a raw rate from a handful of games.",
    link: "https://github.com/SirRank0/margin/pull/16",
  },
  {
    date: "2026-11-11",
    text: "Assigning a street can change the chance again, using games at the rank you picked, instead of always adding nothing.",
    link: "https://github.com/SirRank0/margin/pull/15",
  },
  {
    date: "2026-11-11",
    text: "Pair and matchup stats now count heroes across the whole team, not just the same lane.",
    link: "https://github.com/SirRank0/margin/pull/14",
  },
  {
    date: "2026-11-11",
    text: "The ability order help text was rewritten in plain language.",
    link: "https://github.com/SirRank0/margin/pull/3",
  },
  {
    date: "2026-11-11",
    text: "Ability order can be filtered by rank.",
    link: "https://github.com/SirRank0/margin/pull/2",
  },
  {
    date: "2026-11-11",
    text: "Ability order rebuilt: compares whole upgrade plans (which ability to max first and second, rush vs spread) from real match data, with close alternatives you can switch to.",
    link: "https://github.com/SirRank0/margin/pull/1",
  },
];
