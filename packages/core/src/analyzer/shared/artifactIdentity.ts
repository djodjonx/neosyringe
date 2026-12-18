// The identity lives in `model/artifactIdentity.ts`. This path keeps its names. `resolveArtifactIdentity` takes the root
// as its second argument: the caller gives the root its analysis used, or `undefined` when it has none.
export {
  CollisionRegistry,
  artifactDescriptor,
  artifactId,
  hashArtifactDescriptor,
  resolveArtifactIdentity,
  type ArtifactIdentity,
  type ArtifactSource,
} from '../../model/artifactIdentity';
