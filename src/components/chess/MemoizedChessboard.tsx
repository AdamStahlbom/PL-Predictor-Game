"use client";

import { memo, useMemo } from "react";
import { Chessboard, type Arrow } from "react-chessboard";
import type { ChessColor } from "@/types/chess";

interface MemoizedChessboardProps {
  boardId: string;
  position: string;
  boardOrientation: ChessColor;
  arrows: Arrow[];
  animationsEnabled: boolean;
}

const FAST_ANIMATION_MS = 90;

/**
 * Isolated, memoized chessboard wrapper optimized for CPU rendering:
 * - React.memo prevents re-renders when Stockfish eval graph/sidebar updates.
 * - No drop-shadow, box-shadow, or backdrop-blur on board or pieces.
 * - Fast 90ms animations (or 0ms when disabled / prefers-reduced-motion).
 */
const MemoizedChessboard = memo(function MemoizedChessboard({
  boardId,
  position,
  boardOrientation,
  arrows,
  animationsEnabled,
}: MemoizedChessboardProps) {
  const options = useMemo(
    () => ({
      id: boardId,
      position,
      boardOrientation,
      arrows,
      allowDragging: false,
      allowDrawingArrows: false,
      clearArrowsOnPositionChange: false,
      showAnimations: animationsEnabled,
      animationDurationInMs: animationsEnabled ? FAST_ANIMATION_MS : 0,
      boardStyle: {
        borderRadius: "10px",
        boxShadow: "none",
      },
    }),
    [boardId, position, boardOrientation, arrows, animationsEnabled],
  );

  return (
    <div className="w-full max-w-[min(64vh,640px)] aspect-square rounded-xl overflow-hidden border border-gray-300 [contain:layout_paint]">
      <Chessboard options={options} />
    </div>
  );
});

export default MemoizedChessboard;
