// Heights of the console hub, as pure functions of the text scale (see mapMetrics for why): the
// primary region holds the heading and one card per registered game, each one name line high (a game
// that is not playable yet adds the "Coming soon" badge on the same row), which keeps two playable
// cards and a soon one within a phone's portrait primary region at the budget; the rail holds the
// focused game's tagline over Play (as the title shows the chosen starter's hint under its strip). In
// landscape the one-line announcement of a game that is not playable yet is reserved under the cards
// (battleMetrics.messageHeight); in portrait it sits in the info band.
import { GAMES, type GameDef } from '@kinfall/core/games/registry';

import { lineHeight, messageHeight, RAIL_GAP } from './battleMetrics';
import { textLines } from './textFit';
import { buttonHeight } from './titleMetrics';

export const MAIN_PAD = 4;
export const MAIN_GAP = 4;
export const RAIL_PAD = 4;
export { RAIL_GAP, buttonHeight };

export const HEADING_SIZE = 15;
export const NAME_SIZE = 16;
export const TAGLINE_SIZE = 13;
/** The most lines the focused game's tagline takes in the rail; it shrinks to fit them (down to TAGLINE_MIN_SCALE). */
export const TAGLINE_LINES_MAX = 6;
export const TAGLINE_MIN_SCALE = 0.7;
export const BADGE_SIZE = 12;
/** Vertical room the card's frame takes around its content (as the title's starter cards). */
export const CARD_CHROME = 16;
/** Space between the name and the badge of a soon card. */
export const CARD_GAP = 4;
/** Padding and border of the badge, top and bottom. */
export const BADGE_CHROME = 4;

export function headingHeight(scale: number): number {
  return lineHeight(HEADING_SIZE, scale);
}

/** The badge: one line of text with its padding and border. */
export function badgeHeight(scale: number): number {
  return lineHeight(BADGE_SIZE, scale) + BADGE_CHROME;
}

/** Horizontal room a card frame and padding take (both sides): the name and the badge share what is left. */
export const CARD_SIDE = 24;

/** Width (dp) the rail's tagline wraps in: the rail (landscape) or the band (portrait), less its padding. */
export function taglineWidth(railWidth: number): number {
  return railWidth - 2 * RAIL_PAD;
}

/**
 * Lines a tagline takes in a rail `railWidth` wide (1 to TAGLINE_LINES_MAX): the estimate of the text at its
 * smallest shrunk size, which is the size the text view fits it to. A longer text than the cap is cut (the
 * accessible name of the card has it all), and the fit tests prove it never is.
 */
export function taglineLines(text: string, railWidth: number, scale: number): number {
  return Math.min(TAGLINE_LINES_MAX, textLines(text, taglineWidth(railWidth), TAGLINE_SIZE * TAGLINE_MIN_SCALE, scale));
}

/** Lines the rail keeps for the tagline: the longest of every game's, so focusing another game never moves Play. */
export function railTaglineLines(tagline: (game: GameDef) => string, railWidth: number, scale: number): number {
  return Math.max(...GAMES.map((g) => taglineLines(tagline(g), railWidth, scale)));
}

/** Height of the tagline box in the rail. */
export function taglineHeight(scale: number, lines: number): number {
  return lines * lineHeight(TAGLINE_SIZE, scale);
}

/** Height of a card, 48 dp at least: the name, and for a game that is not playable yet the badge beside it (the taller). */
export function cardHeight(scale: number, status: GameDef['status']): number {
  const body = status === 'playable' ? lineHeight(NAME_SIZE, scale) : Math.max(lineHeight(NAME_SIZE, scale), badgeHeight(scale));
  return Math.max(48, CARD_CHROME + body);
}

/** Every card plus the gaps between them. */
export function listHeight(scale: number): number {
  return GAMES.reduce((sum, g) => sum + cardHeight(scale, g.status), 0) + (GAMES.length - 1) * MAIN_GAP;
}

/** The primary region content: padding, the heading (when shown) and the card list. */
export function mainHeight(scale: number, heading = true): number {
  return 2 * MAIN_PAD + (heading ? headingHeight(scale) + MAIN_GAP : 0) + listHeight(scale);
}

/** What the primary region must have: the content, and in landscape the reserved announcement line. */
export function primaryNeed(scale: number, landscape: boolean, heading = true): number {
  return mainHeight(scale, heading) + (landscape ? messageHeight(scale, 1) : 0);
}

/** Room the fit tests keep free in the primary region (a gesture bar or cutout inset the contract does not know). */
export const SPARE = 10;

/**
 * Whether the visible heading ("Choose a game") has room above the cards. The cards come first: a window
 * too tight for both drops the heading, and the list keeps its accessible name (the radio group label) and
 * the app title stays in the HUD.
 */
export function showHeading(primaryHeight: number, scale: number, landscape: boolean): boolean {
  return primaryNeed(scale, landscape, true) + SPARE <= primaryHeight;
}

/** The rail: the focused game's tagline (`lines` lines) over Play. */
export function railHeight(scale: number, lines: number): number {
  return 2 * RAIL_PAD + taglineHeight(scale, lines) + RAIL_GAP + buttonHeight(scale);
}

/** Padding and border of the badge, left and right, both sides together. */
export const BADGE_PAD_X = 10;
