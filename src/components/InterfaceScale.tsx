import React, { createContext, useContext } from 'react';
import {
  Text as NativeText,
  StyleSheet,
  type TextProps,
  type TextStyle,
} from 'react-native';

export const InterfaceScaleContext = createContext(1);

export const InterfaceScaledText = React.memo(function InterfaceScaledText({
  style,
  ...props
}: TextProps) {
  const scale = useContext(InterfaceScaleContext);
  const flattenedStyle = StyleSheet.flatten(style) as TextStyle | undefined;

  if (scale === 1 || typeof flattenedStyle?.fontSize !== 'number') {
    return <NativeText {...props} style={style} />;
  }

  const scaledStyle: TextStyle = {
    fontSize: flattenedStyle.fontSize * scale,
    ...(typeof flattenedStyle.lineHeight === 'number'
      ? { lineHeight: flattenedStyle.lineHeight * scale }
      : {}),
    ...(typeof flattenedStyle.letterSpacing === 'number'
      ? { letterSpacing: flattenedStyle.letterSpacing * scale }
      : {}),
  };

  return <NativeText {...props} style={[style, scaledStyle]} />;
});
