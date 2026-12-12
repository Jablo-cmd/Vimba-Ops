import ResourceManager from "../components/ResourceManager";
import type {Profile} from "../types";
import {resourceConfigs,type ResourceKind} from "./resources";

export default function ModulePage({kind,profile}:{kind:ResourceKind;profile:Profile}){
  return <ResourceManager key={kind} config={resourceConfigs[kind]} role={profile.role}/>;
}
