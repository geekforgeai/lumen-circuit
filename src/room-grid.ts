// Centre, tyre baseline and width as percentages of a bounded, safe-area stage.
// Put the local car in front without reordering the accessible roster or
// recreating thumbnails when a guest joins or leaves.
type Bay=readonly [x:number,ground:number,width:number]
const positions:readonly Bay[][]=[
  [[50,77,52]],
  [[31,77,49],[76,66,41]],
  [[42,77,45],[16,58,30],[81,61,34]],
  [[35,75,48],[15,57,30],[66,60,27],[89,55,22]],
  [[30,78,35],[17,48,24],[50,47,24],[83,48,24],[70,78,35]],
  [[49,79,33],[16,77,30],[23,47,23],[55,46,23],[85,47,23],[82,77,30]]
]
export function gridPosition(count:number,index:number,self:number):Bay{
  const slot=index===self?0:index<self?index+1:index
  return positions[count-1][slot]
}
