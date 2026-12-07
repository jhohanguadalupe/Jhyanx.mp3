import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import { formatDuration } from '../utils/formatters';

interface SleepTimerModalProps {
  visible: boolean;
  onClose: () => void;
}

const MINUTE_OPTIONS = [5, 15, 30, 45, 60];

export function SleepTimerModal({ visible, onClose }: SleepTimerModalProps) {
  const {
    sleepTimerMode,
    sleepSecondsLeft,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
  } = usePlayer();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity
          activeOpacity={1}
          style={styles.card}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.header}>
            <Ionicons name="moon" size={22} color={COLORS.violet} />
            <Text style={styles.title}>Temporizador de apagado</Text>
          </View>

          {sleepTimerMode !== 'off' ? (
            <View style={styles.statusBanner}>
              <Text style={styles.statusText}>
                {sleepTimerMode === 'end_of_track'
                  ? 'Se pausará al terminar la canción actual'
                  : `Pausa automática en ${formatDuration(sleepSecondsLeft)}`}
              </Text>
            </View>
          ) : null}

          <View style={styles.grid}>
            {MINUTE_OPTIONS.map((mins) => (
              <TouchableOpacity
                key={mins}
                style={styles.optionBtn}
                onPress={() => {
                  setSleepTimerMinutes(mins);
                  onClose();
                }}
              >
                <Text style={styles.optionText}>{mins} min</Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={[styles.optionBtn, styles.fullBtn]}
              onPress={() => {
                setSleepTimerEndOfTrack();
                onClose();
              }}
            >
              <Text style={styles.optionText}>Al terminar canción actual</Text>
            </TouchableOpacity>
          </View>

          {sleepTimerMode !== 'off' ? (
            <TouchableOpacity
              style={styles.cancelTimerBtn}
              onPress={() => {
                cancelSleepTimer();
                onClose();
              }}
            >
              <Text style={styles.cancelTimerText}>Desactivar temporizador</Text>
            </TouchableOpacity>
          ) : null}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.borderGlow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  title: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  statusBanner: {
    backgroundColor: COLORS.violetSoft,
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.violet,
  },
  statusText: {
    color: COLORS.text,
    textAlign: 'center',
    fontSize: 13.5,
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  optionBtn: {
    width: '30.5%',
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  fullBtn: {
    width: '100%',
  },
  optionText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  cancelTimerBtn: {
    marginTop: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 59, 92, 0.16)',
    borderWidth: 1,
    borderColor: COLORS.red,
    alignItems: 'center',
  },
  cancelTimerText: {
    color: COLORS.red,
    fontSize: 14,
    fontWeight: '700',
  },
});
