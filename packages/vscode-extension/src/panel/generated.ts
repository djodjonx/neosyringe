import type { SelectedBinding } from '@djodjonx/neosyringe-core/context';
import type { PanelRegistration, Place } from './protocol';

export interface GeneratedRequest {
  tsconfig: string;
  /** Where the container is declared: the file to transform. */
  container: Place;
  registration: PanelRegistration;
}

/** The file as the build writes it, and where the service is made in it; or why there is none. */
export type GeneratedAnswer = { text: string; offset: number } | { error: string };

export function generatedCode(_request: GeneratedRequest, _chosen: SelectedBinding): GeneratedAnswer {
  return { text: '', offset: 0 };
}
