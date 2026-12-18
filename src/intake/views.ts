export const photoViews = [
  {id: 'left', label: 'Left', hint: 'Left buccal · teeth in occlusion'},
  {id: 'right', label: 'Right', hint: 'Right buccal · teeth in occlusion'},
  {id: 'center', label: 'Center', hint: 'Frontal · retracted lips'},
  {id: 'top', label: 'Top', hint: 'Maxillary occlusal'},
  {id: 'bottom', label: 'Bottom', hint: 'Mandibular occlusal'},
] as const

export type PhotoViewId = (typeof photoViews)[number]['id']
export type PhotoSet = Record<PhotoViewId, string>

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
