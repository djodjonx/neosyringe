import { TSContext } from '../../TSContext';
import { resolveArtifactIdentity as resolveArtifactIdentityAt } from '../../model/artifactIdentity';
import type { ArtifactSource } from '../../model/artifactIdentity';
import type { ArtifactIdentity } from '../../model/artifactIdentity';

// The identity lives in `model/artifactIdentity.ts`. This path keeps its names. Its `resolveArtifactIdentity` keeps the
// call form of before: the root defaults to the one the caller set on `TSContext`.
export {
  CollisionRegistry,
  artifactDescriptor,
  artifactId,
  hashArtifactDescriptor,
  type ArtifactIdentity,
  type ArtifactSource,
} from '../../model/artifactIdentity';

export function resolveArtifactIdentity(
  input: ArtifactSource,
  root: string | undefined = TSContext.knownProjectRoot,
): ArtifactIdentity {
  return resolveArtifactIdentityAt(input, root);
}
