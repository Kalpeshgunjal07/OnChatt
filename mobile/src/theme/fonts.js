export const FONTS = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  displaySemibold: 'PlusJakartaSans_600SemiBold',
  displayBold: 'PlusJakartaSans_700Bold',
  displayExtrabold: 'PlusJakartaSans_800ExtraBold',
};

export const SOCIAL_TYPE = {
  h1: {
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.5,
  },
  h2: {
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.35,
  },
  title: {
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.25,
  },
  body: {
    fontFamily: FONTS.regular,
    letterSpacing: -0.1,
  },
  bodyMedium: {
    fontFamily: FONTS.medium,
    letterSpacing: -0.1,
  },
  label: {
    fontFamily: FONTS.bold,
    letterSpacing: -0.15,
  },
  handle: {
    fontFamily: FONTS.semibold,
    letterSpacing: 0,
  },
};
