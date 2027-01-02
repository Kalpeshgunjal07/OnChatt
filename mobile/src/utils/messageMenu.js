/**
 * Pure positioning math for the floating message reaction & action popover.
 * No React Native imports so it can be unit-tested directly in Node.
 */

export const MENU_STACK_GAP = 4;
export const MENU_ANCHOR_GAP = 6;
export const MENU_SCREEN_MARGIN = 12;
export const EMOJI_BAR_HEIGHT = 46;
export const MENU_ROW_HEIGHT = 44;

function clampNum(val, min, max) {
  if (max <= min) return min;
  return Math.min(max, Math.max(min, val));
}

export function getActionMenuWidth(screenWidth) {
  const safeW = Number(screenWidth) > 0 ? Number(screenWidth) : 360;
  return Math.min(208, Math.max(174, Math.round(safeW * 0.52)));
}

export function getEmojiBarWidth(screenWidth, emojiCount = 5, hasAddButton = true) {
  const safeW = Number(screenWidth) > 0 ? Number(screenWidth) : 360;
  const totalSlots = Math.max(1, emojiCount + (hasAddButton ? 1 : 0));
  const ideal = Math.max(220, totalSlots * 38 + 20);
  return Math.min(ideal, safeW - MENU_SCREEN_MARGIN * 2);
}

/**
 * Keeps the reaction bar length constant:
 * - If nextEmoji is already present, leaves the list unchanged.
 * - Otherwise replaces ONLY the last emoji slot.
 */
export function replaceLastReaction(reactions, nextEmoji) {
  if (!Array.isArray(reactions) || reactions.length === 0) return reactions;
  if (!nextEmoji || typeof nextEmoji !== 'string') return reactions;
  if (reactions.includes(nextEmoji)) return reactions;
  return [...reactions.slice(0, reactions.length - 1), nextEmoji];
}

/**
 * Computes responsive screen coordinates for the floating emoji pill (top)
 * tightly stacked above the single-column action card (MENU_STACK_GAP = 4px),
 * anchored to the long-pressed bubble's side.
 *
 * Placement modes:
 * - 'above':   stacked [emoji pill + action card] cleanly above the bubble
 * - 'below':   stacked [emoji pill + action card] cleanly below the bubble
 * - 'overlay': tight viewport fallback clamped inside safe area
 */
export function computeMessageMenuPosition({
  anchor,
  isMe = false,
  screenWidth = 360,
  screenHeight = 760,
  safeTop = 88,
  safeBottom = 660,
  emojiCount = 5,
  hasAddButton = true,
  actionCount = 4,
}) {
  const w = Number(screenWidth) > 0 ? Number(screenWidth) : 360;
  const h = Number(screenHeight) > 0 ? Number(screenHeight) : 760;
  const topBound = Math.max(8, Number(safeTop) || 0);
  const bottomBound = Math.min(h - 8, Number(safeBottom) || h - 80);

  const emojiBarWidth = getEmojiBarWidth(w, emojiCount, hasAddButton);
  const menuWidth = getActionMenuWidth(w);
  const menuHeight = actionCount * MENU_ROW_HEIGHT + 8;
  const stackedHeight = EMOJI_BAR_HEIGHT + MENU_STACK_GAP + menuHeight;

  const anchorX = Number(anchor?.x);
  const anchorY = Number(anchor?.y);
  const anchorW = Number(anchor?.width);
  const anchorH = Number(anchor?.height);
  const hasBox =
    Number.isFinite(anchorX) &&
    Number.isFinite(anchorY) &&
    Number.isFinite(anchorW) &&
    anchorW > 0 &&
    Number.isFinite(anchorH) &&
    anchorH > 0;

  const msgLeft = hasBox ? anchorX : isMe ? w * 0.35 : MENU_SCREEN_MARGIN;
  const msgRight = hasBox ? anchorX + anchorW : isMe ? w - MENU_SCREEN_MARGIN : w * 0.65;
  const msgTop = hasBox ? anchorY : Math.round((topBound + bottomBound) / 2) - 24;
  const msgBottom = hasBox ? anchorY + anchorH : msgTop + 48;
  const msgHeight = msgBottom - msgTop;

  // Horizontal alignment: stick to the message's own side (right for me, left for them).
  const rightEdge = clampNum(msgRight, MENU_SCREEN_MARGIN + menuWidth, w - MENU_SCREEN_MARGIN);
  const leftEdge = clampNum(msgLeft, MENU_SCREEN_MARGIN, w - MENU_SCREEN_MARGIN - menuWidth);

  const emojiLeft = isMe
    ? clampNum(rightEdge - emojiBarWidth, MENU_SCREEN_MARGIN, w - MENU_SCREEN_MARGIN - emojiBarWidth)
    : clampNum(leftEdge, MENU_SCREEN_MARGIN, w - MENU_SCREEN_MARGIN - emojiBarWidth);
  const menuLeft = isMe
    ? clampNum(rightEdge - menuWidth, MENU_SCREEN_MARGIN, w - MENU_SCREEN_MARGIN - menuWidth)
    : clampNum(leftEdge, MENU_SCREEN_MARGIN, w - MENU_SCREEN_MARGIN - menuWidth);

  const spaceAbove = msgTop - topBound;
  const spaceBelow = bottomBound - msgBottom;
  const canFitAbove = spaceAbove >= stackedHeight + MENU_ANCHOR_GAP;
  const canFitBelow = spaceBelow >= stackedHeight + MENU_ANCHOR_GAP;

  let mode = 'overlay';
  let emojiTop = topBound;
  let menuTop = topBound + EMOJI_BAR_HEIGHT + MENU_STACK_GAP;

  // Always keep emoji pill tightly stacked right above the action menu card.
  if (canFitBelow && !canFitAbove) {
    mode = 'below';
    emojiTop = msgBottom + MENU_ANCHOR_GAP;
    menuTop = emojiTop + EMOJI_BAR_HEIGHT + MENU_STACK_GAP;
  } else if (canFitAbove) {
    mode = 'above';
    menuTop = msgTop - menuHeight - MENU_ANCHOR_GAP;
    emojiTop = menuTop - EMOJI_BAR_HEIGHT - MENU_STACK_GAP;
  } else if (canFitBelow) {
    mode = 'below';
    emojiTop = msgBottom + MENU_ANCHOR_GAP;
    menuTop = emojiTop + EMOJI_BAR_HEIGHT + MENU_STACK_GAP;
  } else {
    mode = 'overlay';
    const maxTop = Math.max(topBound, bottomBound - stackedHeight);
    const idealTop =
      msgHeight > 160
        ? msgTop + Math.round((msgHeight - stackedHeight) / 2)
        : msgTop - stackedHeight - MENU_ANCHOR_GAP;
    emojiTop = clampNum(idealTop, topBound, maxTop);
    menuTop = emojiTop + EMOJI_BAR_HEIGHT + MENU_STACK_GAP;
  }

  return {
    mode,
    emojiLeft: Math.round(emojiLeft),
    emojiTop: Math.round(emojiTop),
    emojiBarWidth: Math.round(emojiBarWidth),
    emojiBarHeight: EMOJI_BAR_HEIGHT,
    menuLeft: Math.round(menuLeft),
    menuTop: Math.round(menuTop),
    menuWidth: Math.round(menuWidth),
    menuHeight: Math.round(menuHeight),
  };
}
