// Exercise the same menu paths and pointer types that drivers use.
export async function homeAction(page,selector){
  const touch=await page.evaluate(()=>matchMedia('(pointer:coarse)').matches)
  const press=s=>touch?page.tap(s):page.click(s)
  const events=['#friends','#practice','#mahjong','#rankings','#sprint','#solo','#training','#chooseTrack','#weeklyRace','#medals']
  await press(events.includes(selector)?'#events':'#preferences')
  await press(selector)
  if(['#assist','#deep','#sport','#fullscreen'].includes(selector))await press('#settingsMenu [data-dismiss]')
}
