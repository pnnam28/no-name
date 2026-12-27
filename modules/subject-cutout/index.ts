import { requireOptionalNativeModule } from 'expo-modules-core';

export interface SubjectCutoutResult {
  uri: string;
  cutout_applied: boolean;
  reason?: string;
}

interface SubjectCutoutNativeModule {
  isAvailable(): boolean;
  extractSubjectCutout(image_uri: string): Promise<SubjectCutoutResult>;
}

const native_module = requireOptionalNativeModule<SubjectCutoutNativeModule>('SubjectCutout');

export function isCutoutAvailable(): boolean {
  if (!native_module) return false;
  try {
    return native_module.isAvailable();
  } catch {
    return false;
  }
}

export async function extractSubjectCutout(image_uri: string): Promise<SubjectCutoutResult> {
  if (!native_module) {
    return {
      uri: image_uri,
      cutout_applied: false,
      reason: 'native_module_unavailable',
    };
  }
  try {
    const result = await native_module.extractSubjectCutout(image_uri);
    if (!result || typeof result.uri !== 'string') {
      return {
        uri: image_uri,
        cutout_applied: false,
        reason: 'invalid_native_result',
      };
    }
    return {
      uri: result.uri,
      cutout_applied: Boolean(result.cutout_applied),
      reason: result.reason,
    };
  } catch {
    return {
      uri: image_uri,
      cutout_applied: false,
      reason: 'native_error',
    };
  }
}
