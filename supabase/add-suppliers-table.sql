-- ============================================================================
-- MiniLikha Migration: Create & Seed `suppliers` Table in Supabase
-- Paste & Run this entire script in Supabase Dashboard -> SQL Editor
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL DEFAULT '',
  supplier_code TEXT NOT NULL DEFAULT '',
  org_name TEXT NOT NULL DEFAULT 'Bead Charms',
  name TEXT NOT NULL UNIQUE,
  contact_person TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  platform_link TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  material_focus TEXT NOT NULL DEFAULT '',
  materials_supplied TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT 'GCash / Bank Transfer / COD',
  lead_time_days INTEGER NOT NULL DEFAULT 3,
  lead_time INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep alias columns synchronized automatically for cross-system sync compatibility
CREATE OR REPLACE FUNCTION public.sync_suppliers_columns()
RETURNS TRIGGER AS $$
BEGIN
  IF COALESCE(NEW.code, '') = '' AND COALESCE(NEW.supplier_code, '') <> '' THEN
    NEW.code := NEW.supplier_code;
  END IF;
  NEW.supplier_code := COALESCE(NEW.code, '');

  IF COALESCE(NEW.platform_link, '') = '' AND COALESCE(NEW.website, '') <> '' THEN
    NEW.platform_link := NEW.website;
  END IF;
  NEW.website := COALESCE(NEW.platform_link, '');

  IF COALESCE(NEW.material_focus, '') = '' AND COALESCE(NEW.materials_supplied, '') <> '' THEN
    NEW.material_focus := NEW.materials_supplied;
  ELSIF COALESCE(NEW.materials_supplied, '') = '' AND COALESCE(NEW.material_focus, '') <> '' THEN
    NEW.materials_supplied := NEW.material_focus;
  ELSE
    NEW.materials_supplied := COALESCE(NEW.material_focus, NEW.materials_supplied, '');
  END IF;

  IF NEW.lead_time_days IS NULL AND NEW.lead_time IS NOT NULL THEN
    NEW.lead_time_days := NEW.lead_time;
  END IF;
  NEW.lead_time := COALESCE(NEW.lead_time_days, 3);
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_suppliers_columns ON public.suppliers;
CREATE TRIGGER trg_sync_suppliers_columns
BEFORE INSERT OR UPDATE ON public.suppliers
FOR EACH ROW EXECUTE FUNCTION public.sync_suppliers_columns();

-- Grant access to PostgREST roles (anon, authenticated, service_role)
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow full access to suppliers" ON public.suppliers;
CREATE POLICY "Allow full access to suppliers"
  ON public.suppliers
  FOR ALL
  TO anon, authenticated, service_role
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.suppliers TO anon, authenticated, service_role;

-- Seed complete Supplier records (including BloomPack, SparkleCharm, Tintin Bazar, and Bead/Clay partners)
INSERT INTO public.suppliers (
  code, org_name, name, contact_person, email, phone, address,
  platform_link, material_focus, payment_terms, lead_time_days, status, notes
)
VALUES
  (
    'SUP-001',
    'Bead Charms',
    'Manila Miyuki & Glass Bead Co.',
    'Clarisse Tan',
    'orders@manilabeadco.ph',
    '(0917) 820-4411',
    '418 Villalobos St., Quiapo Craft District, Manila',
    'https://www.manilabeadco.ph',
    'Japanese Glass Seed Beads, 18K Gold Lobster Clasps, Elastic Cord',
    'Bank Transfer / GCash / COD',
    3,
    'Active',
    'Primary wholesale supplier for Miyuki 11/0 & 8/0 glass seed beads and gold-plated findings.'
  ),
  (
    'SUP-002',
    'Bead Charms',
    'EcoTimber & Recycled Bead Crafts PH',
    'Marco Villanueva',
    'supply@ecotimberbeads.ph',
    '(0918) 933-1024',
    '82 Shoe Ave., Sta. Elena, Marikina City',
    'https://www.ecotimberbeads.ph',
    'Carved Acacia & Cocoa Wood Beads, Coconut Shell, Natural Seeds, Bamboo & Recycled Sea-Glass Beads',
    'Bank Transfer / GCash (50% deposit on bulk wood & natural organic lots)',
    4,
    'Active',
    'Sustainably crafted Philippine wood beads, coconut shell discs, bamboo tubes, natural seeds, and frosted recycled sea-glass.'
  ),
  (
    'SUP-003',
    'Bead Charms',
    'PolyPastel Studio Imports',
    'Hannah Soriano',
    'hello@polypastel.ph',
    '(0917) 554-0982',
    '29 East Capitol Drive, Kapitolyo, Pasig City',
    'https://www.polypastel.ph',
    'Plastic & Acrylic Beads, Pastel Flower & Star Beads, Lightweight Alphabet Pony Beads',
    'GCash / Bank Transfer / COD',
    2,
    'Active',
    'Supplies glossy pastel acrylic flower beads, star charms, and lightweight plastic alphabet & pony beads.'
  ),
  (
    'SUP-004',
    'Bead Charms',
    'Tintin Bazar',
    'Wholesale Sales & RFQ Desk',
    'sales@tintinbazar.com',
    '(0917) 192-2329',
    '704 Sto. Cristo St., San Nicolas, Manila',
    'https://www.tintinbazar.com',
    'Craft Glue, Jewelry Adhesives, Beading Cord & Studio Findings',
    'Bank Transfer / GCash / Cash upon pickup or prior to provincial shipping',
    6,
    'Active',
    'San Nicolas wholesale craft adhesive, cord, and beadwork hardware supplier.'
  ),
  (
    'SUP-005',
    'Bead Charms',
    'BloomPack Eco Studio Packaging',
    'Jerome Bautista',
    'sales@bloompack.ph',
    '(0917) 309-8821',
    '145 P. Tuazon Blvd., Cubao, Quezon City',
    'https://www.bloompack.ph',
    'Blush Organza Pouches, Glassine Bags, Foil Care Cards & Velvet Boxes',
    'GCash / Bank Transfer (Net 15 for studio orders)',
    3,
    'Active',
    'Custom pink glassine, velvet gift boxes, and organza pouches for MiniLikha retail orders.'
  ),
  (
    'SUP-006',
    'Bead Charms',
    'SparkleCharm Craft Findings',
    'Alyssa Bautista',
    'accessories.supplier@minilikha.ph',
    '(0919) 642-1180',
    'Poblacion District, Davao City',
    'https://sparklecharm.minilikha.ph',
    'Glitter, Keychains, Decorative Accessories & Swivel Clasps',
    'GCash / COD',
    2,
    'Active',
    'Keychain clasps, glitter resin charms, and decorative beadwork findings.'
  ),
  (
    'SUP-007',
    'Bead Charms',
    'LuxePearl & Crystal Palawan',
    'Patricia Mendoza',
    'wholesale@luxepearl.ph',
    '(0920) 811-4590',
    'Rizal Ave., Puerto Princesa / Makati Showroom',
    'https://www.luxepearl.ph',
    'Freshwater Baroque Pearls, Natural Rose Quartz & Crystal Gemstone Beads',
    'Bank Transfer (BPI / BDO) / GCash',
    5,
    'Active',
    'Ethically sourced Palawan freshwater pearls and natural 6mm rose quartz gemstone strands.'
  )
ON CONFLICT (name) DO UPDATE SET
  code = EXCLUDED.code,
  org_name = EXCLUDED.org_name,
  contact_person = EXCLUDED.contact_person,
  email = EXCLUDED.email,
  phone = EXCLUDED.phone,
  address = EXCLUDED.address,
  platform_link = EXCLUDED.platform_link,
  material_focus = EXCLUDED.material_focus,
  payment_terms = EXCLUDED.payment_terms,
  lead_time_days = EXCLUDED.lead_time_days,
  status = EXCLUDED.status,
  notes = EXCLUDED.notes,
  updated_at = NOW();

NOTIFY pgrst, 'reload schema';
