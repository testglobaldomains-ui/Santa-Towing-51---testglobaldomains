/**
 * Santa Towing - Inventory Hooks
 *
 * Provides reactive access to inventory collections persisted in Supabase PostgreSQL:
 * - Cars for sale (`cars`)
 * - Rentals (`rentals`)
 * - Auto parts (`parts`)
 * - Gallery items (`gallery_items`)
 * - FAQs (`faqs`)
 * - Careers / Jobs (`careers`)
 *
 * Falls back cleanly to `DEFAULT_*` datasets until hydrated or when tables are empty.
 */

import { useEffect, useState } from 'react';
import {
  DEFAULT_CARS,
  DEFAULT_RENTALS,
  DEFAULT_PARTS,
  DEFAULT_GALLERY,
  DEFAULT_FAQS,
  DEFAULT_CAREERS,
  InventoryCar,
  InventoryRental,
  InventoryPart,
  InventoryGalleryItem,
  InventoryFaq,
  InventoryCareer,
} from '../data/inventoryDefaults';
import {
  getCachedInventory,
  hydrateInventoryFromSupabase,
  isInventoryHydrated,
  subscribeToInventory,
} from '../lib/inventoryStorage';

function useInventorySnapshot() {
  const [snapshot, setSnapshot] = useState(() => getCachedInventory());

  useEffect(() => {
    setSnapshot({ ...getCachedInventory() });
    if (!isInventoryHydrated()) {
      void hydrateInventoryFromSupabase();
    }
    return subscribeToInventory(() => {
      setSnapshot({ ...getCachedInventory() });
    });
  }, []);

  return snapshot;
}

/**
 * Cars for Sale Hook
 * @param includeHidden If false (default), filters out hidden items for public view
 */
export function useInventoryCars(includeHidden = false): {
  cars: InventoryCar[];
  allCars: InventoryCar[];
  getCarByIdOrSlug: (idOrSlug: string | number | undefined) => InventoryCar | undefined;
} {
  const { cars: storedCars } = useInventorySnapshot();
  const safeCars = Array.isArray(storedCars) ? storedCars : DEFAULT_CARS;
  const cars = includeHidden ? safeCars : safeCars.filter((c) => !c.hidden);

  const getCarByIdOrSlug = (idOrSlug: string | number | undefined): InventoryCar | undefined => {
    if (idOrSlug === undefined || idOrSlug === null || idOrSlug === '') return undefined;
    const searchStr = String(idOrSlug).toLowerCase();
    return safeCars.find(
      (c) => String(c.id).toLowerCase() === searchStr || (c.slug && c.slug.toLowerCase() === searchStr)
    );
  };

  return { cars, allCars: safeCars, getCarByIdOrSlug };
}

/**
 * Rentals Hook
 * @param includeHidden If false (default), filters out hidden items for public view
 */
export function useInventoryRentals(includeHidden = false): {
  rentals: InventoryRental[];
  allRentals: InventoryRental[];
  getRentalByIdOrSlug: (idOrSlug: string | number | undefined) => InventoryRental | undefined;
} {
  const { rentals: storedRentals } = useInventorySnapshot();
  const safeRentals = Array.isArray(storedRentals) ? storedRentals : DEFAULT_RENTALS;
  const rentals = includeHidden ? safeRentals : safeRentals.filter((r) => !r.hidden);

  const getRentalByIdOrSlug = (idOrSlug: string | number | undefined): InventoryRental | undefined => {
    if (idOrSlug === undefined || idOrSlug === null || idOrSlug === '') return undefined;
    const searchStr = String(idOrSlug).toLowerCase();
    return safeRentals.find(
      (r) =>
        String(r.id).toLowerCase() === searchStr ||
        (r.slug && r.slug.toLowerCase() === searchStr) ||
        (r.categorySlug && r.categorySlug.toLowerCase() === searchStr) ||
        (r.type && r.type.toLowerCase().includes(searchStr))
    );
  };

  return { rentals, allRentals: safeRentals, getRentalByIdOrSlug };
}

/**
 * Auto Parts Hook
 * @param includeHidden If false (default), filters out hidden items for public view
 */
export function useInventoryParts(includeHidden = false): {
  parts: InventoryPart[];
  allParts: InventoryPart[];
  getPartByIdOrSlug: (idOrSlug: string | number | undefined) => InventoryPart | undefined;
} {
  const { parts: storedParts } = useInventorySnapshot();
  const safeParts = Array.isArray(storedParts) ? storedParts : DEFAULT_PARTS;
  const parts = includeHidden ? safeParts : safeParts.filter((p) => !p.hidden);

  const getPartByIdOrSlug = (idOrSlug: string | number | undefined): InventoryPart | undefined => {
    if (idOrSlug === undefined || idOrSlug === null || idOrSlug === '') return undefined;
    const searchStr = String(idOrSlug).toLowerCase();
    return safeParts.find(
      (p) => String(p.id).toLowerCase() === searchStr || (p.slug && p.slug.toLowerCase() === searchStr)
    );
  };

  return { parts, allParts: safeParts, getPartByIdOrSlug };
}

/**
 * Gallery Hook
 * @param includeHidden If false (default), filters out hidden items for public view
 */
export function useInventoryGallery(includeHidden = false): {
  galleryItems: InventoryGalleryItem[];
  allGalleryItems: InventoryGalleryItem[];
} {
  const { gallery: storedGallery } = useInventorySnapshot();
  const safeGallery = Array.isArray(storedGallery) ? storedGallery : DEFAULT_GALLERY;
  const galleryItems = includeHidden ? safeGallery : safeGallery.filter((g) => !g.hidden);

  return { galleryItems, allGalleryItems: safeGallery };
}

/**
 * FAQs Hook
 * @param includeHidden If false (default), filters out hidden items for public view
 */
export function useInventoryFaqs(includeHidden = false): {
  faqs: InventoryFaq[];
  allFaqs: InventoryFaq[];
} {
  const { faqs: storedFaqs } = useInventorySnapshot();
  const safeFaqs = Array.isArray(storedFaqs) ? storedFaqs : DEFAULT_FAQS;
  const faqs = includeHidden ? safeFaqs : safeFaqs.filter((f) => !f.hidden);

  return { faqs, allFaqs: safeFaqs };
}

/**
 * Careers Hook
 * @param includeHidden If false (default), filters out hidden items for public view
 */
export function useInventoryCareers(includeHidden = false): {
  careers: InventoryCareer[];
  allCareers: InventoryCareer[];
  getCareerByIdOrSlug: (idOrSlug: string | number | undefined) => InventoryCareer | undefined;
} {
  const { careers: storedCareers } = useInventorySnapshot();
  const safeCareers = Array.isArray(storedCareers) ? storedCareers : DEFAULT_CAREERS;
  const careers = includeHidden ? safeCareers : safeCareers.filter((c) => !c.hidden);

  const getCareerByIdOrSlug = (idOrSlug: string | number | undefined): InventoryCareer | undefined => {
    if (idOrSlug === undefined || idOrSlug === null || idOrSlug === '') return undefined;
    const searchStr = String(idOrSlug).toLowerCase();
    return safeCareers.find(
      (c) => String(c.id).toLowerCase() === searchStr || (c.slug && c.slug.toLowerCase() === searchStr)
    );
  };

  return { careers, allCareers: safeCareers, getCareerByIdOrSlug };
}
