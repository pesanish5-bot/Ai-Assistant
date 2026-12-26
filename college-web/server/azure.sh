#!/usr/bin/env bash
# Runs in Azure Cloud Shell (portal.azure.com, the >_ button), signed in as the owner. Makes the one server:
#   bash azure.sh <name for the address> "<public key from the PC>" [region]
set -euo pipefail

NAME="${1:-}"; KEY="${2:-}"; REGION="${3:-indiasouthcentral}"
GROUP=bakshi-college
[[ "$NAME" =~ ^[a-z][a-z0-9-]{2,40}[a-z0-9]$ ]] || { echo "Give a name of small letters, numbers and -, for example: study-room-27"; exit 1; }
[[ "$KEY" =~ ^ssh-(ed25519|rsa)\  ]] || { echo "Give the public key from the PC in quotes. It begins with ssh-ed25519."; exit 1; }

echo "Subscription: $(az account show --query name -o tsv)"
allowed="$(az policy assignment list --query "[].parameters.listOfAllowedLocations.value[]" -o tsv 2>/dev/null || true)"
if [ -n "$allowed" ] && ! grep -qx "$REGION" <<<"$allowed"; then
  echo "This subscription does not allow $REGION. Allowed:"; echo "$allowed"
  echo "Start again with one of them at the end."; exit 1
fi
echo "This makes a server with 1 processor, 2 GB memory and a 32 GB disk in $REGION."
echo "It costs about 23 to 28 dollars a month from your credit, from now until you delete it. Azure lists no price for this size here; look under Cost Management after a day."
read -rp "Type yes to make it: " answer
[ "$answer" = yes ] || { echo "Nothing was made."; exit 0; }

az group create --name "$GROUP" --location "$REGION" --output none
az vm create --resource-group "$GROUP" --name "$GROUP" --location "$REGION" --output none \
  --image Debian:debian-13:13-gen2:latest --size Standard_B1ms --storage-sku StandardSSD_LRS --os-disk-size-gb 32 \
  --admin-username azureuser --authentication-type ssh --ssh-key-values "$KEY" \
  --public-ip-sku Standard --public-ip-address-dns-name "$NAME" --nsg-rule SSH
az vm open-port --resource-group "$GROUP" --name "$GROUP" --port 80,443 --priority 900 --output none
echo "The server is ready. Its address: $(az vm show -d --resource-group "$GROUP" --name "$GROUP" --query fqdns -o tsv)"
echo "To delete it with everything on it later: az group delete --name $GROUP"
