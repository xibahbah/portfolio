// Shared by the desktop and mobile galleries and the darkroom.
globalThis.portfolioGallery = {
  photos: /** @type {{full:string, thumb:string, width?:number, height?:number, title?:string, alt?:string}[]} */ ([
    { thumb: "thumbs/1.png", full: "website/1.png", width: 3659, height: 4735 },
    { thumb: "thumbs/2.png", full: "website/2.png", width: 3551, height: 4595 },
    { thumb: "thumbs/3.png", full: "website/3.png", width: 3607, height: 4667 },
    { thumb: "thumbs/4.png", full: "website/4.png", width: 2566, height: 3321 },
    { thumb: "thumbs/5.png", full: "website/5.png", width: 2016, height: 2609 },
    { thumb: "thumbs/6.png", full: "website/6.png", width: 3442, height: 4454 },
    { thumb: "thumbs/moses.png", full: "thumbs/moses.png", width: 3469, height: 4489 },
    { thumb: "thumbs/7.png", full: "website/7.jpg", width: 5999, height: 3979 },
    { thumb: "thumbs/8.png", full: "website/8.png", width: 1579, height: 2043 },
    { thumb: "thumbs/9.png", full: "website/9.png", width: 3639, height: 4709 },
    { thumb: "thumbs/10.png", full: "website/10.png", width: 3796, height: 4912 },
    { thumb: "thumbs/11.png", full: "website/11.png", width: 3872, height: 2695 },
    { thumb: "thumbs/12.png", full: "website/12.png", width: 3301, height: 4272 },
    { thumb: "thumbs/13.png", full: "website/13.png", width: 1272, height: 954 },
    { thumb: "thumbs/14.png", full: "website/14.png", width: 1898, height: 2040 },
    { thumb: "thumbs/15.png", full: "website/15.png", width: 5754, height: 3163 },
    { thumb: "thumbs/16.png", full: "website/16.png", width: 3868, height: 2615 },
    { thumb: "thumbs/17.png", full: "website/17.png", width: 2191, height: 3037 },
    { thumb: "thumbs/18.png", full: "website/18.jpg", width: 5036, height: 3357 },
    { thumb: "thumbs/19.png", full: "website/19.png", width: 3380, height: 4374 },
    { thumb: "thumbs/20.png", full: "website/20.png", width: 1417, height: 1833 },
    { thumb: "thumbs/21.png", full: "website/21.png", width: 1336, height: 1729 },
    { thumb: "thumbs/really.png", full: "website/really.png", width: 936, height: 1210 }
  ]),
  // Fill a slot with a repo-relative image path. Only filled slots join the
  // desktop/mobile Photo galleries and the underwater field. A thumbnail,
  // title, alt text and original width/height can also be supplied.
  photoSlots: [
    {full: ""}, // 01
    {full: ""}, // 02
    {full: ""}, // 03
    {full: ""}, // 04
    {full: ""}, // 05
    {full: ""}, // 06
    {full: ""}, // 07
    {full: ""}, // 08
    {full: ""}, // 09
    {full: ""}, // 10
    {full: ""}, // 11
    {full: ""}, // 12
    {full: ""}, // 13
    {full: ""}, // 14
    {full: ""}, // 15
    {full: ""}, // 16
    {full: ""}, // 17
    {full: ""}, // 18
    {full: ""}, // 19
    {full: ""}, // 20
    {full: ""}, // 21
    {full: ""}, // 22
    {full: ""}, // 23
    {full: ""}, // 24
    {full: ""}, // 25
    {full: ""}, // 26
    {full: ""}, // 27
    {full: ""}, // 28
    {full: ""}, // 29
    {full: ""}, // 30
  ],
  editorials: [{
    id: 'selin',
    name: 'Selin Magazine',
    meta: 'September Issue · 2025',
    models: ['Alexandra Dologa', 'Sher Liza', 'Masha Koust', 'Xiaoyu Cao'],
    makeup: ['Hui Shen', 'Pai Peng'],
    imagesElement: 'selin-images'
  }]
};

// Keep empty paths out of image requests, layout, picking, and navigation.
for (const slot of globalThis.portfolioGallery.photoSlots) {
  const full = slot.full.trim();
  if (full) globalThis.portfolioGallery.photos.push({thumb: full, ...slot, full});
}
