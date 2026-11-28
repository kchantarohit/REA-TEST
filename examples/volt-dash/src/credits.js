// Credits and licences shown in Settings -> Credits. Every third-party asset that ships in
// the app is listed here with its licence text (see ASSETS.md for sources and commits).
import ofl from './fonts/OFL-bricolage-grotesque.txt';
import threeMit from './licenses/three-LICENSE.txt';

/** @type {{name: string, what: string, by: string, license: string, url: string, text?: string}[]} */
export const CREDITS = [
  {
    name: 'Volt Dash',
    what: 'Game creator',
    by: 'KK',
    license: 'Original game',
    url: '',
  },
  {
    name: 'The crew, Clank, the scooter and the city',
    what: '3D models, rigs, animation, textures and shaders',
    by: 'Made for Volt Dash. The couriers are modelled, rigged and skinned from code in Blender (art/build_models.py); everything else is generated in the game.',
    license: 'Original work, part of Volt Dash',
    url: '',
  },
  {
    name: 'Bricolage Grotesque',
    what: 'Display and interface typeface',
    by: 'The Bricolage Grotesque Project Authors (Mathieu Triay)',
    license: 'SIL Open Font License 1.1',
    url: 'https://github.com/ateliertriay/bricolage',
    text: ofl,
  },
  {
    name: 'three.js',
    what: '3D engine (r170)',
    by: 'three.js authors',
    license: 'MIT License',
    url: 'https://github.com/mrdoob/three.js',
    text: threeMit,
  },
];
