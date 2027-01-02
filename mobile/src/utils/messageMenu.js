/**
 * Pure positioning math for the floating message reaction & action popover.
 * No React Native imports so it can be unit-tested directly in Node.
 */

export const MENU_GAP = 8;
export const MENU_SCREEN_MARGIN = 12;
export const EMOJI_BAR_HEIGHT = 48;
export const MENU_ROW_HEIGHT = 44;
export const TALL_BUBBLE_THRESHOLD = 175;

function clampNum(val, min, max) {
  if (max <= min) return min;
  return Math.min(max, Math.max(min, val));
}

export function getActionMenuWidth(screenWidth) {
  const safeW = Number(screenWidth) > 0 ? Number(screenWidth) : 360;
  return Math.min(208, Math.max(174, Math.round(safeW * 0.52)));
}

export function getEmojiBarWidth(screenWidth, emojiCount = 5) {
  const safeW = Number(screenWidth) > 0 ? Number(screenWidth) : 360;
  const ideal = Math.max(224, emojiCount * 44 + 22);
  return Math.min(ideal, safeW - MENU_SCREEN_MARGIN * 2);
}

/**
 * Computes responsive screen coordinates for the floating emoji pill (top)
 * and single-column action card (below), anchored to the long-pressed bubble's side.
 *
 * Placement modes:
 * - 'around': short bubble in the middle -> emoji pill above bubble, action card below bubble
 * - 'above':  bubble near bottom -> stacked [emoji pill + action card] cleanly above bubble
 * - 'below':  bubble near top -> stacked [emoji pill + action card] cleanly below bubble
 * - 'overlay': tall media bubble or tight viewport -> stacked neatly beside bubble edge within safe area
 */
export function computeMessageMenuPosition({
  anchor,
  isMe = false,
  screenWidth = 360,
  screenHeight = 760,
  safeTop = 88,
  safeBottom = 660,
  emojiCount = 5,
  actionCount = 4,
}) {
  const w = Number(screenWidth) > 0 ? Number(screenWidth) : 360;
  const h = Number(screenHeight) > 0 ? Number(screenHeight) : 760;
  const topBound = Math.max(8, Number(safeTop) || 0);
  const bottomBound = Math.min(h - 8, Number(safeBottom) || h - 80);

  const emojiBarWidth = getEmojiBarWidth(w, emojiCount);
  const menuWidth = getActionMenuWidth(w);
  const menuHeight = actionCount * MENU_ROW_HEIGHT + 8;
  const stackedHeight = EMOJI_BAR_HEIGHT + MENU_GAP + menuHeight;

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
  const canFitAround =
    msgHeight <= TALL_BUBBLE_THRESHOLD &&
    spaceAbove >= EMOJI_BAR_HEIGHT + MENU_GAP &&
    spaceBelow >= menuHeight + MENU_GAP;
  const canFitAbove = spaceAbove >= stackedHeight + MENU_GAP;
  const canFitBelow = spaceBelow >= stackedHeight + MENU_GAP;

  let mode = 'overlay';
  let emojiTop = topBound;
  let menuTop = topBound + EMOJI_BAR_HEIGHT + MENU_GAP;

  if (canFitAround) {
    mode = 'around';
    emojiTop = msgTop - EMOJI_BAR_HEIGHT - MENU_GAP;
    menuTop = msgBottom + MENU_GAP;
  } else if (canFitAbove) {
    mode = 'above';
    menuTop = msgTop - menuHeight - MENU_GAP;
    emojiTop = menuTop - EMOJI_BAR_HEIGHT - MENU_GAP;
  } else if (canFitBelow) {
    mode = 'below';
    emojiTop = msgBottom + MENU_GAP;
    menuTop = emojiTop + EMOJI_BAR_HEIGHT + MENU_GAP;
  } else {
    mode = 'overlay';
    const maxTop = Math.max(topBound, bottomBound - stackedHeight);
    const idealTop =
      msgHeight > TALL_BUBBLE_THRESHOLD
        ? msgTop + Math.round((msgHeight - stackedHeight) / 2)
        : msgTop - stackedHeight - MENU_GAP;
    emojiTop = clampNum(idealTop, topBound, maxTop);
    menuTop = emojiTop + EMOJI_BAR_HEIGHT + MENU_GAP;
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
