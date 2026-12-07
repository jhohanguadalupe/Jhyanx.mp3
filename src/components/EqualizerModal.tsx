import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { Ionicons } from '@expo/vector-icons';
import { EQUALIZER_PRESETS, EQ_BAND_LABELS } from '../constants/equalizer';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';

interface EqualizerModalProps {
  visible: boolean;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5];

export function EqualizerModal({ visible, onClose }: EqualizerModalProps) {
  const {
    eqState,
    setEqEnabled,
    selectEqPreset,
    updateEqBand,
    playbackRate,
    setPlaybackRate,
    volume,
    setVolume,
  } = usePlayer();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="options" size={22} color={COLORS.cyan} />
              <Text style={styles.title}>Ecualizador y Audio</Text>
            </View>
            <View style={styles.headerRight}>
              <Switch
                value={eqState.enabled}
                onValueChange={setEqEnabled}
                trackColor={{ false: COLORS.border, true: COLORS.cyanSoft }}
                thumbColor={eqState.enabled ? COLORS.cyan : COLORS.textMuted}
              />
              <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.sectionLabel}>Perfiles</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.presetsRow}
            >
              {EQUALIZER_PRESETS.map((preset) => {
                const active = eqState.preset === preset.id;
                return (
                  <TouchableOpacity
                    key={preset.id}
                    style={[styles.presetChip, active && styles.presetChipActive]}
                    onPress={() => selectEqPreset(preset.id)}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        active && styles.presetTextActive,
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              {eqState.preset === 'custom' ? (
                <View style={[styles.presetChip, styles.presetChipActive]}>
                  <Text style={[styles.presetText, styles.presetTextActive]}>
                    Personalizado
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            <Text style={styles.sectionLabel}>Bandas de frecuencia (dB)</Text>
            <View style={styles.bandsCard}>
              {EQ_BAND_LABELS.map((freq, index) => {
                const val = eqState.bands[index];
                return (
                  <View key={freq} style={styles.bandRow}>
                    <Text style={styles.bandFreq}>{freq}</Text>
                    <Slider
                      style={styles.bandSlider}
                      minimumValue={-12}
                      maximumValue={12}
                      step={1}
                      value={val}
                      disabled={!eqState.enabled}
                      minimumTrackTintColor={eqState.enabled ? COLORS.cyan : COLORS.textMuted}
                      maximumTrackTintColor={COLORS.border}
                      thumbTintColor={eqState.enabled ? COLORS.magenta : COLORS.textMuted}
                      onValueChange={(v) => updateEqBand(index, v)}
                    />
                    <Text style={styles.bandValue}>
                      {val > 0 ? `+${val}` : `${val}`} dB
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>Volumen y Velocidad</Text>
            <View style={styles.bandsCard}>
              <View style={styles.bandRow}>
                <Ionicons name="volume-high" size={18} color={COLORS.cyan} />
                <Slider
                  style={styles.bandSlider}
                  minimumValue={0}
                  maximumValue={1}
                  step={0.05}
                  value={volume}
                  minimumTrackTintColor={COLORS.cyan}
                  maximumTrackTintColor={COLORS.border}
                  thumbTintColor={COLORS.cyan}
                  onValueChange={setVolume}
                />
                <Text style={styles.bandValue}>{Math.round(volume * 100)}%</Text>
              </View>

              <View style={styles.speedRow}>
                <Text style={styles.speedLabel}>Velocidad:</Text>
                <View style={styles.speedChips}>
                  {SPEED_OPTIONS.map((rate) => {
                    const active = Math.abs(playbackRate - rate) < 0.01;
                    return (
                      <TouchableOpacity
                        key={rate}
                        style={[styles.speedChip, active && styles.speedChipActive]}
                        onPress={() => setPlaybackRate(rate)}
                      >
                        <Text
                          style={[
                            styles.speedChipText,
                            active && styles.speedChipTextActive,
                          ]}
                        >
                          {rate}x
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </View>

            <Text style={styles.infoNote}>
              Nota: El volumen y la velocidad actúan en tiempo real sobre el audio. Los perfiles de bandas guardan tu configuración y, si compilas un APK personalizado con módulo nativo DSP Android (AudioEffect), pueden conectarse directamente al ecualizador del sistema.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: '86%',
    borderTopWidth: 1,
    borderColor: COLORS.borderGlow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  sectionLabel: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 10,
    marginBottom: 8,
  },
  presetsRow: {
    gap: 8,
    paddingBottom: 6,
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  presetChipActive: {
    backgroundColor: COLORS.cyanSoft,
    borderColor: COLORS.cyan,
  },
  presetText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  presetTextActive: {
    color: COLORS.cyan,
  },
  bandsCard: {
    backgroundColor: COLORS.bgElevated,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  bandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  bandFreq: {
    color: COLORS.text,
    width: 52,
    fontSize: 12.5,
    fontWeight: '600',
  },
  bandSlider: {
    flex: 1,
    height: 34,
  },
  bandValue: {
    color: COLORS.cyan,
    width: 50,
    textAlign: 'right',
    fontSize: 12.5,
    fontWeight: '600',
  },
  speedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  speedLabel: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  speedChips: {
    flexDirection: 'row',
    gap: 6,
  },
  speedChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  speedChipActive: {
    borderColor: COLORS.magenta,
    backgroundColor: COLORS.magentaSoft,
  },
  speedChipText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  speedChipTextActive: {
    color: COLORS.magenta,
  },
  infoNote: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    lineHeight: 17,
    marginTop: 12,
  },
});
