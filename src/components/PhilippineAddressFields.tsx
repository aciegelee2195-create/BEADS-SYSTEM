import { useMemo, useState } from "react"
import locations from "../philippine-locations.json"

const normal = (value: string) => value.toLowerCase().replace(/^(city|municipality) of /, "").trim()
const sortNames = (items: string[]) => [...new Set(items)].sort((a, b) => a.localeCompare(b))

export default function PhilippineAddressFields({ province: initialProvince, city: initialCity, barangay: initialBarangay }: { province: string; city: string; barangay: string }) {
  const [manual, setManual] = useState(false)
  const [province, setProvince] = useState(initialProvince || "")
  const [city, setCity] = useState(initialCity || "")
  const [barangay, setBarangay] = useState(initialBarangay || "")
  const provinceCode = locations.provinces.find((entry) => normal(entry[1]) === normal(province))?.[0]
  const cities = useMemo(() => locations.cities.filter((entry) => entry[2] === provinceCode), [provinceCode])
  const cityCode = cities.find((entry) => normal(entry[1]) === normal(city))?.[0]
  const barangays = useMemo(() => sortNames(locations.barangays.filter((entry) => entry[0] === cityCode).map((entry) => entry[1])), [cityCode])
  const provinces = sortNames(locations.provinces.map((entry) => entry[1]))
  const cityNames = sortNames(cities.map((entry) => entry[1]))
  const options = (values: string[], current: string) => current && !values.includes(current) ? [current, ...values] : values
  if (manual) return <>
    <div className="checkout-field-row">
      <div><label htmlFor="prof-province">Province / Metro Manila</label><input id="prof-province" name="province" value={province} onChange={(e) => setProvince(e.target.value)} /></div>
      <div><label htmlFor="prof-city">City / Municipality</label><input id="prof-city" name="city" value={city} onChange={(e) => setCity(e.target.value)} /></div>
    </div>
    <div><label htmlFor="prof-barangay">Barangay</label><input id="prof-barangay" name="barangay" value={barangay} onChange={(e) => setBarangay(e.target.value)} /></div>
    <button type="button" className="text-xs font-bold text-[#be185d] underline" onClick={() => setManual(false)}>Choose from location list</button>
  </>
  return <>
    <div className="checkout-field-row">
      <div><label htmlFor="prof-province">Province / Metro Manila</label><select id="prof-province" name="province" value={province} onChange={(e) => { setProvince(e.target.value); setCity(""); setBarangay("") }}><option value="">Select province</option>{options(provinces, province).map((name) => <option key={name}>{name}</option>)}</select></div>
      <div><label htmlFor="prof-city">City / Municipality</label><select id="prof-city" name="city" value={city} onChange={(e) => { setCity(e.target.value); setBarangay("") }}><option value="">Select city / municipality</option>{options(cityNames, city).map((name) => <option key={name}>{name}</option>)}</select></div>
    </div>
    <div><label htmlFor="prof-barangay">Barangay</label><select id="prof-barangay" name="barangay" value={barangay} onChange={(e) => setBarangay(e.target.value)}><option value="">Select barangay</option>{options(barangays, barangay).map((name) => <option key={name}>{name}</option>)}</select></div>
    <button type="button" className="text-xs font-bold text-[#be185d] underline" onClick={() => setManual(true)}>Location not listed? Enter it manually</button>
  </>
}
