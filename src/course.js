import {Vector3} from 'three'

const R=42
const point=new Vector3(), side=new Vector3(), aim=new Vector3()
function ease(x){
  const u=Math.max(0,Math.min(x,1))
  return u*u*(3-2*u)
}
export class Course {
  constructor(seed=Math.random()*4294967296){
    this.rocks=[]
    this.id=0
    this.seed=seed>>>0
    this.nextField=0
    this.nextSpike=47
    const sign=this.rand()<.5?1:-1
    for(const [x,s,r,h] of [
      [-39,-24,4.7,6.2],[11,-34,3.8,4.8],[38,-14,5,6.3],
      [-19,-5,4.2,5.2],[24,18,5.5,7.3],[-25,19,5.5,6],
      [-11,42,3.8,4.2],[39,46,4.6,6.5],[0,68,5.5,6.5],
      [-51,7,3.9,5.3],[14,52,3.6,5.2]
    ]){
      const lat=x*sign/R
      this.add(new Vector3(Math.sin(lat),Math.cos(lat)*Math.sin(s/R),Math.cos(lat)*Math.cos(s/R)),r,h,false,0)
    }
    const start=new Vector3(0,0,1)
    this.scatter(start,0,0,30,560,-.19)
  }
  rand(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0
    return this.seed/4294967296
  }
  add(n,r,h,spike,distance){
    this.rocks.push({id:++this.id,n:n.clone(),r,h,spike,born:distance,
      age:0,rise:spike?0:1,show:spike?0:1})
  }
  // The geodesic exclusion zone includes clearance for the entire rotating
  // hull. Even at peak density the expanded obstacles remain disjoint.
  fits(n,r,gap){
    for(const other of this.rocks){
      const min=r+other.r+gap
      if(n.dot(other.n)>Math.cos(min/R))return false
    }
    return true
  }
  scatter(n,distance,difficulty,target,attempts,limit=-.48){
    for(let i=0;i<attempts&&this.rocks.length<target;i++){
      const z=2*this.rand()-1, theta=this.rand()*Math.PI*2,k=Math.sqrt(1-z*z)
      point.set(k*Math.sin(theta),k*Math.cos(theta),z)
      if(n.dot(point)>limit)continue
      const r=2.7+this.rand()*3.32
      if(this.fits(point,r,13.2-5.2*difficulty)){
        this.add(point,r,r*(.84+.66*this.rand()),false,distance)
      }
    }
  }
  update(n,forward,distance,dt){
    const difficulty=1-Math.exp(-distance/740)
    for(const rock of this.rocks)if(rock.spike&&rock.rise<1){
      rock.age+=dt
      rock.show=ease(rock.age/.35)
      rock.rise=ease((rock.age-.62)/.51)
    }
    if(distance>=this.nextField){
      this.nextField=distance+6
      // Replace islands only when completely hidden by the horizon.
      for(let i=this.rocks.length-1;i>=0;i--){
        const rock=this.rocks[i]
        if(distance-rock.born>(rock.spike?80:202)&&n.dot(rock.n)<-.49){
          this.rocks[i]=this.rocks[this.rocks.length-1]
          this.rocks.pop()
        }
      }
      this.scatter(n,distance,difficulty,Math.round(30+34*difficulty),100)
    }
    if(distance<this.nextSpike)return
    this.nextSpike=distance+9
    side.crossVectors(forward,n)
    for(let k=0;k<16;k++){
      const delta=(this.rand()-.5)*(.18+k*.048)
      const theta=(41+this.rand()*7)/R
      const radius=1.15+1.05*this.rand()
      aim.copy(forward).multiplyScalar(Math.cos(delta)).addScaledVector(side,Math.sin(delta))
      point.copy(n).multiplyScalar(Math.cos(theta)).addScaledVector(aim,Math.sin(theta))
      if(!this.fits(point,radius,7.6))continue
      this.add(point,radius,2.4+3.1*this.rand(),true,distance)
      this.nextSpike=distance+70-43*difficulty+this.rand()*17
      break
    }
  }
}
