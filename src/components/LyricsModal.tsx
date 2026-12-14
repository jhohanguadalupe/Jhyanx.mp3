import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePlaybackProgress, usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import { getActiveLyricIndex, parseLyrics } from '../utils/lyrics';

interface LyricsModalProps {
  visible: boolean;
  onClose: () => void;
}

function formatLrcTag(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);
  return `[${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}.${cs < 10 ? '0' : ''}${cs}]`;
}

export function LyricsModal({ visible, onClose }: LyricsModalProps) {
  const { currentTrack, seekTo, getLyricsForTrack, setTrackLyrics } =
    usePlayer();
  const { currentTime } = usePlaybackProgress();

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const stored = currentTrack ? getLyricsForTrack(currentTrack.id) : '';

  useEffect(() => {
    if (visible && currentTrack) {
      setDraft(stored);
      setIsEditing(!stored.trim());
    }
  }, [visible, currentTrack, stored]);

  const parsed = useMemo(() => parseLyrics(stored), [stored]);
  const activeIdx = useMemo(
    () => (parsed.synced ? getActiveLyricIndex(parsed.lines, currentTime) : -1),
    [parsed, currentTime]
  );

  if (!currentTrack) return null;

  const handleSave = () => {
    setTrackLyrics(currentTrack.id, draft);
    setIsEditing(false);
  };

  const handleAppendTimestamp = () => {
    const tag = formatLrcTag(currentTime);
    setDraft((prev) => (prev ? `${prev}\n${tag} ` : `${tag} `));
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.title} numberOfLines={1}>
                Letras • {currentTrack.title}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {parsed.synced
                  ? 'Formato sincronizado (.lrc) activo'
                  : 'Soporta texto libre o formato [mm:ss.xx]'}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.modeBtn}
              onPress={() => setIsEditing((prev) => !prev)}
            >
              <Ionicons
                name={isEditing ? 'eye-outline' : 'create-outline'}
                size={20}
                color={COLORS.cyan}
              />
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          {isEditing ? (
            <View style={styles.editorBox}>
              <View style={styles.editorToolbar}>
                <TouchableOpacity
                  style={styles.timestampBtn}
                  onPress={handleAppendTimestamp}
                >
                  <Ionicons name="time-outline" size={16} color={COLORS.cyan} />
                  <Text style={styles.timestampText}>
                    Insertar marca {formatLrcTag(currentTime)}
                  </Text>
                </TouchableOpacity>
              </View>

              <TextInput
                style={styles.textArea}
                multiline
                textAlignVertical="top"
                placeholder={
                  'Pega aquí la letra de tu canción...\n\nEjemplo sincronizado:\n[00:12.50]Primera línea de la canción\n[00:18.20]Segunda línea al ritmo'
                }
                placeholderTextColor={COLORS.textMuted}
                value={draft}
                onChangeText={setDraft}
              />

              <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
                <Ionicons name="checkmark" size={18} color="#07070D" />
                <Text style={styles.saveBtnText}>Guardar letra</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <ScrollView
              style={styles.lyricsScroll}
              contentContainerStyle={styles.lyricsContent}
              showsVerticalScrollIndicator={false}
            >
              {parsed.lines.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Ionicons name="musical-note-outline" size={38} color={COLORS.textMuted} />
                  <Text style={styles.emptyText}>
                    Esta canción aún no tiene letra guardada. Toca el ícono de lápiz arriba para agregarla.
                  </Text>
                </View>
              ) : (
                parsed.lines.map((line, index) => {
                  const isActive = index === activeIdx;
                  return (
                    <TouchableOpacity
                      key={`${index}-${line.text}`}
                      disabled={line.timeSec === null}
                      onPress={() => {
                        if (line.timeSec !== null) {
                          seekTo(line.timeSec);
                        }
                      }}
                      style={styles.lineTouchable}
                    >
                      <Text
                        style={[
                          styles.lyricLine,
                          isActive && styles.lyricLineActive,
                          line.timeSec !== null && !isActive && styles.lyricLineDim,
                        ]}
                      >
                        {line.text}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 24,
    height: '78%',
    borderTopWidth: 1,
    borderColor: COLORS.borderGlow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerMeta: {
    flex: 1,
  },
  title: {
    color: COLORS.text,
    fontSize: 16.5,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  modeBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: COLORS.cyanSoft,
    marginRight: 6,
  },
  closeBtn: {
    padding: 4,
  },
  editorBox: {
    flex: 1,
    marginTop: 12,
  },
  editorToolbar: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  timestampBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.cyanSoft,
    borderWidth: 1,
    borderColor: COLORS.borderGlow,
  },
  timestampText: {
    color: COLORS.cyan,
    fontSize: 12.5,
    fontWeight: '600',
  },
  textArea: {
    flex: 1,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 14,
    color: COLORS.text,
    fontSize: 14.5,
    lineHeight: 22,
  },
  saveBtn: {
    marginTop: 12,
    backgroundColor: COLORS.cyan,
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  saveBtnText: {
    color: '#07070D',
    fontSize: 15,
    fontWeight: '700',
  },
  lyricsScroll: {
    flex: 1,
    marginTop: 12,
  },
  lyricsContent: {
    paddingBottom: 32,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 50,
    paddingHorizontal: 20,
    gap: 12,
  },
  emptyText: {
    color: COLORS.textSecondary,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  },
  lineTouchable: {
    paddingVertical: 7,
  },
  lyricLine: {
    color: COLORS.text,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: '500',
    textAlign: 'center',
  },
  lyricLineDim: {
    color: COLORS.textSecondary,
  },
  lyricLineActive: {
    color: COLORS.cyan,
    fontSize: 20,
    fontWeight: '800',
  },
});
