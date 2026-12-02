import { useState, useEffect } from "react";

const STORAGE_KEY = "bakabase-filter-options-threshold";

export const DEFAULT_FILTER_OPTIONS_THRESHOLD = 30;

/**
 * Get the filter options threshold from localStorage
 * This is a static function that can be called outside of React components
 */
export const getFilterOptionsThreshold = (): number => {
  if (typeof window === "undefined") {
    return DEFAULT_FILTER_OPTIONS_THRESHOLD;
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY);

    if (stored) {
      const value = parseInt(stored, 10);

      if (!isNaN(value) && value > 0) {
        return value;
      }
    }
  } catch (error) {
    console.warn("Failed to read filter options threshold from localStorage:", error);
  }

  return DEFAULT_FILTER_OPTIONS_THRESHOLD;
};

/**
 * Set the filter options threshold to localStorage
 */
export const setFilterOptionsThreshold = (value: number): boolean => {
  if (typeof window === "undefined" || !Number.isSafeInteger(value) || value < 1) return false;

  try {
    localStorage.setItem(STORAGE_KEY, value.toString());
    // Dispatch a custom event so other components can react to the change
    window.dispatchEvent(new CustomEvent("filter-options-threshold-change", { detail: value }));
    return true;
  } catch (error) {
    console.warn("Failed to save filter options threshold to localStorage:", error);
    return false;
  }
};

/**
 * Hook to manage the filter options threshold setting.
 * This threshold determines how many options are shown before collapsing
 * in choice, tags, and multilevel property selectors.
 *
 * @returns [threshold, setThreshold] - Current threshold value and setter function
 *
 * @example
 * const [threshold, setThreshold] = useFilterOptionsThreshold();
 * // threshold defaults to 30
 * // Use setThreshold(50) to change it
 */
export const useFilterOptionsThreshold = (): [number, (value: number) => boolean] => {
  const [threshold, setThresholdState] = useState<number>(getFilterOptionsThreshold);

  // Listen for changes from other components
  useEffect(() => {
    const handleChange = (event: CustomEvent<number>) => {
      setThresholdState(event.detail);
    };

    window.addEventListener("filter-options-threshold-change", handleChange as EventListener);

    return () => {
      window.removeEventListener("filter-options-threshold-change", handleChange as EventListener);
    };
  }, []);

  return [threshold, setFilterOptionsThreshold];
};

export default useFilterOptionsThreshold;
