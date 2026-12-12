import {AsyncBoundary,DataTable,PageHeader,useLoad} from "../components/kit";
import {Card} from "../components/ui";
import {listSites} from "../services/operations";
export default function GeoOperationsPage(){
  const s=useLoad(listSites,[]);
  return <div className="space-y-6"><PageHeader eyebrow="Geospatial" title="Site locations" description="No map is rendered yet: a map provider has not been selected. This is the coordinate register that a map would display."/>
    <Card><AsyncBoundary state={s} isEmpty={d=>d.length===0} emptyTitle="No sites">{d=><DataTable rows={d} columns={[{key:"name",label:"Site"},{key:"city",label:"City"},{key:"latitude",label:"Latitude",render:r=>r.latitude==null?"not set":String(r.latitude)},{key:"longitude",label:"Longitude",render:r=>r.longitude==null?"not set":String(r.longitude)},{key:"geofence_radius_m",label:"Geofence (m)"}]}/>}</AsyncBoundary></Card></div>;
}
