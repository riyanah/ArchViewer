export const photoViews = [
  {id: 'left', label: 'Left', hint: 'Left buccal · teeth in occlusion'},
  {id: 'right', label: 'Right', hint: 'Right buccal · teeth in occlusion'},
  {id: 'center', label: 'Center', hint: 'Frontal · retracted lips'},
  {id: 'top', label: 'Top', hint: 'Maxillary occlusal'},
  {id: 'bottom', label: 'Bottom', hint: 'Mandibular occlusal'},
] as const

export type PhotoViewId = (typeof photoViews)[number]['id']
export type PhotoSet = Record<PhotoViewId, string>

/** Guided Smart Scan order: one photo at a time (front → occlusals → sides). */
export const guideOrder: readonly PhotoViewId[] = ['center', 'top', 'bottom', 'left', 'right']

export const guideCopy: Record<PhotoViewId, {title: string; coach: string; tip: string}> = {
  center: {
    title: 'Front smile',
    coach: 'Face the camera. Retract your lips so the front teeth are clear — like a big natural smile.',
    tip: 'Even lighting helps. Avoid heavy shadows across the midline.',
  },
  top: {
    title: 'Upper teeth',
    coach: 'Tilt your head back and open wide so we can see the biting surfaces of the upper arch.',
    tip: 'Aim the camera toward the palate — capture as many upper teeth as you can.',
  },
  bottom: {
    title: 'Lower teeth',
    coach: 'Tilt your chin down and open so the lower biting surfaces fill the frame.',
    tip: 'Tongue down and out of the way if you can.',
  },
  left: {
    title: 'Left side',
    coach: 'Bite together gently. Turn so the left teeth are in profile — cheek pulled back if needed.',
    tip: 'Keep teeth in occlusion (biting) for this side view.',
  },
  right: {
    title: 'Right side',
    coach: 'Same idea on the right — bite together, cheek back, teeth in clear profile.',
    tip: 'Match the framing of your left photo if you can.',
  },
}

export const demoPhotoPaths: PhotoSet = {
  left: '/demo-photos/left.webp',
  right: '/demo-photos/right.jpg',
  center: '/demo-photos/center.jpg',
  top: '/demo-photos/top.jpg',
  bottom: '/demo-photos/bottom.jpg',
}

export const planningSteps = [
  'Reading submitted photographs…',
  'Estimating arch form and crowding…',
  'Building pretreatment tooth positions…',
  'Generating staged alignment sequence…',
  'Checking contacts and gingival margins…',
  'Preparing ClinCheck-style review…',
]
