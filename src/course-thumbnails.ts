import type {CourseId} from './catalog'
import harbor from './assets/thumbs/harbor.webp'
import cape from './assets/thumbs/cape.webp'
import port from './assets/thumbs/port.webp'
import bridge from './assets/thumbs/bridge.webp'
import sakura from './assets/thumbs/sakura.webp'
import citrus from './assets/thumbs/citrus.webp'
import bazaar from './assets/thumbs/bazaar.webp'
import frost from './assets/thumbs/frost.webp'
import neon from './assets/thumbs/neon.webp'
import hanami from './assets/thumbs/hanami.webp'
import aurora from './assets/thumbs/aurora.webp'
import skyway from './assets/thumbs/skyway.webp'
import caldera from './assets/thumbs/caldera.webp'
import spine from './assets/thumbs/spine.webp'

// Cards are a fraction of the screen. Only the selected background needs full resolution.
export const thumbnails:Record<CourseId,string>={
  harbor,cape,port,bridge,sakura,citrus,bazaar,frost,neon,hanami,aurora,skyway,caldera,spine
}
