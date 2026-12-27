import { MotionPressable as Pressable } from '@/features/MotionPressable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable as RNPressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Canvas,
  Fill,
  Group,
  Image as SkiaImage,
  ImageShader,
  RoundedRect,
  Shader,
  Shadow,
  useImage,
} from '@shopify/react-native-skia';
import * as ImagePicker from 'expo-image-picker';
import { useThemeTokens } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/theme/tokens';
import { isCutoutAvailable } from '../../modules/subject-cutout';
import {
  deleteTempStickerFile,
  fitImageInPaddedBox,
  getDieCutRuntimeEffect,
  getStickerBorderMetrics,
  prepareStickerCutout,
  type PreparedStickerCutout,
} from './sticker-engine';
import { max_sticker_label_length } from './sticker-index';
import type { CustomStickerWithUri, StickerBorderStyle } from './sticker-types';
import type { CreateCustomStickerInput } from './useCustomStickers';

interface StickerMakerModalProps {
  visible: boolean;
  default_label?: string;
  onClose: () => void;
  onCreateSticker: (input: CreateCustomStickerInput) => Promise<CustomStickerWithUri>;
  onCreated: (sticker: CustomStickerWithUri) => void;
}

const preview_size = 208;

const border_options: readonly { id: StickerBorderStyle; label: string }[] = [
  { id: 'clean', label: 'Clean' },
  { id: 'die_cut', label: 'Die-Cut' },
  { id: 'thick', label: 'Thick' },
];

export function StickerMakerModal({
  visible,
  default_label,
  onClose,
  onCreateSticker,
  onCreated,
}: StickerMakerModalProps) {
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const [prepared, setPrepared] = useState<PreparedStickerCutout | null>(null);
  const [border, setBorder] = useState<StickerBorderStyle>('die_cut');
  const [label, setLabel] = useState('');
  const [dark_backdrop, setDarkBackdrop] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const temp_uris_ref = useRef<string[]>([]);

  const cleanupTempUris = useCallback(() => {
    for (const uri of temp_uris_ref.current) {
      deleteTempStickerFile(uri);
    }
    temp_uris_ref.current = [];
  }, []);

  const resetState = useCallback(() => {
    cleanupTempUris();
    setPrepared(null);
    setLabel('');
    setBorder('die_cut');
    setDarkBackdrop(false);
    setProcessing(false);
    setSaving(false);
    setError('');
  }, [cleanupTempUris]);

  useEffect(() => {
    if (!visible) {
      cleanupTempUris();
    }
  }, [visible, cleanupTempUris]);

  useEffect(() => {
    return () => {
      cleanupTempUris();
    };
  }, [cleanupTempUris]);

  const handleClose = () => {
    if (saving) return;
    resetState();
    onClose();
  };

  const processSelectedUri = async (raw_uri: string) => {
    setProcessing(true);
    setError('');
    try {
      const next = await prepareStickerCutout(raw_uri);
      cleanupTempUris();
      temp_uris_ref.current = next.temp_uris;
      setPrepared(next);
      if (!label.trim() && default_label?.trim()) {
        setLabel(default_label.trim().slice(0, max_sticker_label_length));
      }
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Could not prepare that photo as a sticker.',
      );
    } finally {
      setProcessing(false);
    }
  };

  const pickPhoto = async (source: 'library' | 'camera') => {
    if (processing || saving) return;
    setError('');
    try {
      if (source === 'camera') {
        let perm = await ImagePicker.getCameraPermissionsAsync();
        if (!perm.granted && perm.canAskAgain) {
          perm = await ImagePicker.requestCameraPermissionsAsync();
        }
        if (!perm.granted) {
          setError('Allow camera access to snap a sticker.');
          return;
        }
        const shot = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.9,
          allowsEditing: false,
        });
        if (!shot.canceled && shot.assets[0]?.uri) {
          await processSelectedUri(shot.assets[0].uri);
        }
      } else {
        const picked = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.9,
          allowsEditing: false,
          allowsMultipleSelection: false,
        });
        if (!picked.canceled && picked.assets[0]?.uri) {
          await processSelectedUri(picked.assets[0].uri);
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open photos.');
    }
  };

  const handleSave = async () => {
    if (!prepared || saving || processing) return;
    setSaving(true);
    setError('');
    try {
      const created = await onCreateSticker({
        prepared_uri: prepared.uri,
        cutout_applied: prepared.cutout_applied,
        border,
        label,
      });
      onCreated(created);
      resetState();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save sticker.');
    } finally {
      setSaving(false);
    }
  };

  const cutout_notice = useMemo(() => {
    if (!prepared || prepared.cutout_applied) return null;
    if (prepared.reason === 'native_module_unavailable') {
      return 'Photo badge mode · rebuild dev app to unlock AI cutout';
    }
    if (prepared.reason === 'ios_version_unsupported') {
      return 'Photo badge mode · cutout requires iOS 17+';
    }
    return 'No subject detected · saved as a rounded photo badge';
  }, [prepared]);

  const cutout_available = isCutoutAvailable();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <RNPressable style={styles.backdrop} onPress={handleClose}>
        <RNPressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Make a sticker</Text>
              <Text style={styles.subtitle}>
                {cutout_available
                  ? 'On-device cutout with white vinyl edge'
                  : 'Turns any photo into a Polaroid badge sticker'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close sticker maker"
              disabled={saving}
              onPress={handleClose}
              style={styles.close_btn}
            >
              <Text style={styles.close_text}>×</Text>
            </Pressable>
          </View>

          {!prepared && !processing ? (
            <View style={styles.picker_body}>
              <View style={styles.picker_preview_placeholder}>
                <Text style={styles.placeholder_emoji}>✂️</Text>
                <Text style={styles.placeholder_text}>
                  Pick a person, pet, coffee, or landmark
                </Text>
              </View>
              <View style={styles.picker_actions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => { void pickPhoto('library'); }}
                  style={styles.primary_btn}
                >
                  <Text style={styles.primary_btn_text}>Choose photo</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => { void pickPhoto('camera'); }}
                  style={styles.secondary_btn}
                >
                  <Text style={styles.secondary_btn_text}>Quick snap</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.editor_body}>
              <RNPressable
                accessibilityRole="button"
                accessibilityLabel="Tap to toggle preview backdrop"
                onPress={() => setDarkBackdrop((d) => !d)}
                style={[
                  styles.preview_stage,
                  dark_backdrop && styles.preview_stage_dark,
                ]}
              >
                {processing ? (
                  <View style={styles.processing_wrap}>
                    <ActivityIndicator color={tokens.colors.accent} />
                    <Text
                      style={[
                        styles.processing_text,
                        dark_backdrop && { color: '#F7F1E8' },
                      ]}
                    >
                      Cutting out…
                    </Text>
                  </View>
                ) : prepared ? (
                  <StickerCanvasPreview
                    uri={prepared.uri}
                    cutout_applied={prepared.cutout_applied}
                    border={border}
                    size={preview_size}
                  />
                ) : null}
                {!processing && (
                  <Text
                    style={[
                      styles.backdrop_hint,
                      dark_backdrop && { color: 'rgba(247,241,232,0.7)' },
                    ]}
                  >
                    Tap to switch backdrop
                  </Text>
                )}
              </RNPressable>

              {!!cutout_notice && (
                <Text style={styles.notice_pill}>{cutout_notice}</Text>
              )}

              <View style={styles.border_row}>
                {border_options.map((opt) => {
                  const selected = opt.id === border;
                  return (
                    <Pressable
                      key={opt.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      disabled={saving || processing}
                      onPress={() => setBorder(opt.id)}
                      style={[styles.border_pill, selected && styles.border_pill_active]}
                    >
                      <Text
                        style={[
                          styles.border_pill_text,
                          selected && styles.border_pill_text_active,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <TextInput
                value={label}
                onChangeText={setLabel}
                placeholder="Label (optional)"
                placeholderTextColor={tokens.colors.text_muted}
                maxLength={max_sticker_label_length}
                editable={!saving && !processing}
                style={styles.label_input}
              />

              <View style={styles.footer_actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving || processing}
                  onPress={() => { void pickPhoto('library'); }}
                  style={styles.secondary_btn}
                >
                  <Text style={styles.secondary_btn_text}>Change</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: saving || processing, busy: saving }}
                  disabled={saving || processing}
                  onPress={() => { void handleSave(); }}
                  style={[styles.primary_btn, { flex: 1 }, (saving || processing) && styles.btn_disabled]}
                >
                  {saving ? (
                    <ActivityIndicator color={tokens.colors.accent_ink} />
                  ) : (
                    <Text style={styles.primary_btn_text}>Save sticker</Text>
                  )}
                </Pressable>
              </View>
            </View>
          )}

          {!!error && <Text style={styles.error_text}>{error}</Text>}
        </RNPressable>
      </RNPressable>
    </Modal>
  );
}

function StickerCanvasPreview({
  uri,
  cutout_applied,
  border,
  size,
}: {
  uri: string;
  cutout_applied: boolean;
  border: StickerBorderStyle;
  size: number;
}) {
  const image = useImage(uri);
  const effect = useMemo(() => getDieCutRuntimeEffect(), []);
  const metrics = useMemo(() => getStickerBorderMetrics(border, size), [border, size]);

  if (!image) {
    return <ActivityIndicator />;
  }

  if (cutout_applied && effect) {
    const dst = fitImageInPaddedBox(image.width(), image.height(), size, metrics.pad_px);
    const uniforms = {
      u_dst_rect: [dst.x, dst.y, dst.width, dst.height],
      u_img_size: [image.width(), image.height()],
      u_border_px: metrics.border_px,
    };
    return (
      <Canvas style={{ width: size, height: size }}>
        <Fill>
          <Shader source={effect} uniforms={uniforms}>
            <ImageShader
              image={image}
              fit="fill"
              rect={{ x: 0, y: 0, width: image.width(), height: image.height() }}
              tx="clamp"
              ty="clamp"
            />
          </Shader>
        </Fill>
      </Canvas>
    );
  }

  // Squircle photo-badge live preview matching sticker-engine.ts export.
  const badge_pad = Math.round(metrics.border_px + metrics.shadow_sigma * 2 + 4);
  const badge_size = Math.max(48, size - badge_pad * 2);
  const badge_x = (size - badge_size) / 2;
  const badge_y = (size - badge_size) / 2 - metrics.shadow_dy * 0.35;
  const outer_radius = badge_size * 0.28;
  const border_r = outer_radius + metrics.border_px * 0.65;
  const clip_rrect = {
    rect: { x: badge_x, y: badge_y, width: badge_size, height: badge_size },
    rx: outer_radius,
    ry: outer_radius,
  };

  return (
    <Canvas style={{ width: size, height: size }}>
      <RoundedRect
        x={badge_x - metrics.border_px}
        y={badge_y - metrics.border_px}
        width={badge_size + metrics.border_px * 2}
        height={badge_size + metrics.border_px * 2}
        r={border_r}
        color="#FFFDF9"
      >
        <Shadow
          dx={0}
          dy={metrics.shadow_dy}
          blur={metrics.shadow_sigma}
          color="rgba(43, 36, 31, 0.26)"
        />
      </RoundedRect>
      <Group clip={clip_rrect}>
        <SkiaImage
          image={image}
          x={badge_x}
          y={badge_y}
          width={badge_size}
          height={badge_size}
          fit="cover"
        />
      </Group>
    </Canvas>
  );
}

function createStyles(tokens: ThemeTokens) {
  const c = tokens.colors;
  const r = tokens.radius;
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: c.scrim,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 20,
    },
    sheet: {
      width: '100%',
      maxWidth: 360,
      borderRadius: r.sheet,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      padding: 18,
      gap: 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    title: {
      fontFamily: 'Nunito',
      fontSize: 20,
      fontWeight: '800',
      color: c.text_primary,
    },
    subtitle: {
      fontSize: 12,
      fontWeight: '500',
      color: c.text_muted,
      marginTop: 2,
    },
    close_btn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: c.surface_subtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    close_text: {
      fontSize: 22,
      lineHeight: 24,
      fontWeight: '700',
      color: c.text_primary,
    },
    picker_body: {
      gap: 14,
    },
    picker_preview_placeholder: {
      height: 172,
      borderRadius: r.card,
      backgroundColor: c.surface_subtle,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      gap: 8,
    },
    placeholder_emoji: {
      fontSize: 34,
    },
    placeholder_text: {
      fontFamily: 'Nunito',
      fontSize: 14,
      fontWeight: '700',
      color: c.text_muted,
      textAlign: 'center',
    },
    picker_actions: {
      gap: 10,
    },
    editor_body: {
      gap: 12,
    },
    preview_stage: {
      height: preview_size + 24,
      borderRadius: r.card,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    preview_stage_dark: {
      backgroundColor: '#23201D',
      borderColor: '#3D352E',
    },
    processing_wrap: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
    },
    processing_text: {
      fontFamily: 'Nunito',
      fontSize: 14,
      fontWeight: '700',
      color: c.text_primary,
    },
    backdrop_hint: {
      position: 'absolute',
      bottom: 8,
      fontSize: 11,
      fontWeight: '600',
      color: c.text_muted,
    },
    notice_pill: {
      fontSize: 12,
      fontWeight: '600',
      color: c.text_muted,
      backgroundColor: c.surface_subtle,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: r.input,
      textAlign: 'center',
    },
    border_row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    border_pill: {
      flex: 1,
      minHeight: 38,
      borderRadius: r.full,
      backgroundColor: c.surface_subtle,
      borderWidth: 1.5,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    border_pill_active: {
      backgroundColor: c.accent_soft,
      borderColor: c.accent,
    },
    border_pill_text: {
      fontFamily: 'Nunito',
      fontSize: 13,
      fontWeight: '700',
      color: c.text_primary,
    },
    border_pill_text_active: {
      color: c.accent,
      fontWeight: '800',
    },
    label_input: {
      minHeight: 42,
      paddingHorizontal: 14,
      borderRadius: r.input,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
      fontSize: 14,
      color: c.text_primary,
    },
    footer_actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    primary_btn: {
      minHeight: 46,
      paddingHorizontal: 18,
      borderRadius: r.button,
      backgroundColor: c.accent,
      borderBottomWidth: 3,
      borderBottomColor: c.accent_lip,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primary_btn_text: {
      fontFamily: 'Nunito',
      fontSize: 15,
      fontWeight: '800',
      color: c.accent_ink,
    },
    secondary_btn: {
      minHeight: 46,
      paddingHorizontal: 16,
      borderRadius: r.button,
      backgroundColor: c.surface_subtle,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondary_btn_text: {
      fontFamily: 'Nunito',
      fontSize: 14,
      fontWeight: '700',
      color: c.text_primary,
    },
    btn_disabled: {
      opacity: 0.55,
    },
    error_text: {
      fontSize: 12,
      fontWeight: '600',
      color: c.destructive,
      textAlign: 'center',
    },
  });
}
