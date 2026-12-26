import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const html=await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8')
assert.match(html,/Three\.js|three\.js/i)
assert.match(html,/Lumen Circuit contributors/)
assert.match(html,/Game artwork — All rights reserved/)
assert.match(html,/PeerJS/i)
assert.match(html,/id="friends"/)
assert.match(html,/Permission is hereby granted, free of charge/)
assert.doesNotMatch(html,/roadTest|roadNotes|createSideDriver/)
assert.doesNotMatch(html,/<(?:script|link|img)\b[^>]*\b(?:src|href)=["'](?!data:)/i)
assert.doesNotMatch(html,/url\(["']?(?:https?:|\.?\.?\/)/i)
assert.ok((html.match(/data:image\/png;base64,/g)??[]).length>=2,'missing inline textures')
assert.ok((html.match(/data:image\/webp;base64,/g)??[]).length>=6,'missing showroom or course art')
console.log('Verified portable game assets, license notice and exclusion of development drivers.')
