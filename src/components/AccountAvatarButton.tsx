import React from 'react';
import { Image, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';

export function AccountAvatarButton({ sizeScale = 1 }: { sizeScale?: number }) {
  const { googleProfile, accentColor, openAccountModal } = useAuth();
  const buttonSize = Math.round(38 * sizeScale);

  return (
    <TouchableOpacity
      style={[
        styles.btn,
        {
          width: buttonSize,
          height: buttonSize,
          borderRadius: buttonSize / 2,
          borderColor: accentColor,
          shadowColor: accentColor,
        },
      ]}
      onPress={openAccountModal}
      activeOpacity={0.8}
    >
      {googleProfile?.picture ? (
        <Image source={{ uri: googleProfile.picture }} style={{ width: buttonSize, height: buttonSize }} />
      ) : (
        <Ionicons
          name={googleProfile ? 'person' : 'person-circle-outline'}
          size={Math.round(22 * sizeScale)}
          color={accentColor}
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  img: {
    width: 38,
    height: 38,
  },
});
