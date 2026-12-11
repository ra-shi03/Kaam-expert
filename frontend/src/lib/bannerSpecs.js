/**
 * How each banner type is shown in the customer app. Used by both the app and the admin Banners page,
 * so the admin preview always matches what customers see.
 */
export const BANNER_SPECS = {
  APP: {
    ratioLabel: '21:9',
    ratio: 21 / 9,
    width: 1260,
    height: 540,
    aspectClass: 'aspect-[21/9]',
    fitClass: 'object-fill',
    mismatchEffect: 'it will look stretched',
    placement: 'Offers slider on the customer home screen. All banners rotate every 5 seconds.',
  },
  EXPLORE: {
    ratioLabel: '2:1',
    ratio: 2 / 1,
    width: 1200,
    height: 600,
    aspectClass: 'aspect-[2/1]',
    fitClass: 'object-cover',
    mismatchEffect: 'its edges will be cut off',
    placement: 'Top of the customer home screen. Only the newest image or video is shown.',
  },
}

/** Small differences (about 3%) are not visible, so they count as a match. */
export function matchesBannerRatio(width, height, spec) {
  if (!width || !height) return true
  return Math.abs(width / height / spec.ratio - 1) <= 0.03
}
