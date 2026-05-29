import string
import secrets
import json
import random
import hashlib
import os
import getpass

# Core Algorithm Components
all_chars = ''.join(sorted(set(string.printable)))
char_len = len(all_chars)
char_to_index = {c: i for i, c in enumerate(all_chars)}
index_to_char = {i: c for i, c in enumerate(all_chars)}

# File to store encrypted data and password hashes
DATA_FILE = 'jlyn_encrypted_data.json'

def hash_password(password):
    """Hash password using SHA-256"""
    return hashlib.sha256(password.encode()).hexdigest()

def verify_password(password, stored_hash):
    """Verify password against stored hash"""
    return hash_password(password) == stored_hash

def generate_star_map(key):
    """Generate deterministic star mapping based on key"""
    indexes = list(range(char_len))
    rnd = random.Random(int.from_bytes(key, "big"))
    rnd.shuffle(indexes)
    return indexes

def jlyn_star_encrypt(plaintext, key=None):
    """Encrypt plaintext using Jlyn* Algorithm"""
    if key is None:
        key = secrets.token_bytes(32)
    
    star_map = generate_star_map(key)
    char_to_star = {index_to_char[i]: index_to_char[star_map[i]] for i in range(char_len)}
    encrypted_chars = [char_to_star.get(ch, ch) for ch in plaintext]
    encrypted = ''.join(encrypted_chars)
    
    return {"key": key.hex(), "ciphertext": encrypted}

def jlyn_star_decrypt(encrypted_data):
    """Decrypt ciphertext using Jlyn* Algorithm"""
    key = bytes.fromhex(encrypted_data["key"])
    ciphertext = encrypted_data["ciphertext"]
    
    star_map = generate_star_map(key)
    star_to_char = {index_to_char[star_map[i]]: index_to_char[i] for i in range(char_len)}
    decrypted_chars = [star_to_char.get(ch, ch) for ch in ciphertext]
    decrypted = ''.join(decrypted_chars)
    
    return decrypted

def save_encrypted_data(data_id, encrypted_data, password_hash):
    """Save encrypted data and password hash to file"""
    if os.path.exists(DATA_FILE):
        with open(DATA_FILE, 'r') as f:
            all_data = json.load(f)
    else:
        all_data = {}
    
    all_data[data_id] = {
        "encrypted_data": encrypted_data,
        "password_hash": password_hash
    }
    
    with open(DATA_FILE, 'w') as f:
        json.dump(all_data, f)

def load_encrypted_data(data_id):
    """Load encrypted data and password hash from file"""
    if not os.path.exists(DATA_FILE):
        return None
    
    with open(DATA_FILE, 'r') as f:
        all_data = json.load(f)
    
    return all_data.get(data_id)

def list_saved_encryptions():
    """List all saved encryption IDs"""
    if not os.path.exists(DATA_FILE):
        return []
    
    with open(DATA_FILE, 'r') as f:
        all_data = json.load(f)
    
    return list(all_data.keys())

def main():
    """Main application loop"""
    print("\n" + "="*50)
    print("         Welcome to Jlyn* Core-Cipher")
    print("="*50)
    
    while True:
        print("\nChoose an option:")
        print("1. Encrypt Text")
        print("2. Decrypt Text")
        print("3. List Saved Encryptions")
        print("4. Exit")
        
        choice = input("\nEnter your choice (1-4): ").strip()
        
        if choice == '1':
            encrypt_mode()
        elif choice == '2':
            decrypt_mode()
        elif choice == '3':
            list_mode()
        elif choice == '4':
            print("Thank you for using Jlyn* Encryption Tool!")
            break
        else:
            print("❌ Invalid choice. Please enter 1, 2, 3, or 4.")

def encrypt_mode():
    """Handle encryption process"""
    print("\n🔒 ENCRYPTION MODE")
    print("-" * 20)
    
    plaintext = input("Enter text to encrypt: ")
    if not plaintext.strip():
        print("❌ Text cannot be empty!")
        return
    
    # Get password securely
    password = getpass.getpass("Set a password for this encryption: ")
    if not password.strip():
        print("❌ Password cannot be empty!")
        return
    
    confirm_password = getpass.getpass("Confirm password: ")
    if password != confirm_password:
        print("❌ Passwords don't match!")
        return
    
    # Create unique ID for this encryption
    data_id = input("Enter a name/ID for this encryption: ").strip()
    if not data_id:
        data_id = f"encryption_{secrets.token_hex(4)}"
    
    # Check if ID already exists
    if load_encrypted_data(data_id):
        overwrite = input(f"⚠️  ID '{data_id}' already exists. Overwrite? (y/n): ")
        if overwrite.lower() != 'y':
            return
    
    # Encrypt the text
    encrypted_data = jlyn_star_encrypt(plaintext)
    password_hash = hash_password(password)
    
    # Save to file
    save_encrypted_data(data_id, encrypted_data, password_hash)
    
    print(f"\n✅ Text encrypted successfully!")
    print(f"📝 Encryption ID: {data_id}")
    print(f"🔐 Encrypted text: {encrypted_data['ciphertext']}")
    print("💾 Data saved securely.")

def decrypt_mode():
    """Handle decryption process"""
    print("\n🔓 DECRYPTION MODE")
    print("-" * 20)
    
    # Show available encryptions
    saved_ids = list_saved_encryptions()
    if not saved_ids:
        print("❌ No saved encryptions found!")
        return
    
    print("Available encryptions:")
    for i, data_id in enumerate(saved_ids, 1):
        print(f"  {i}. {data_id}")
    
    # Get encryption ID
    data_id = input("\nEnter the encryption ID to decrypt: ").strip()
    
    # Load encrypted data
    stored_data = load_encrypted_data(data_id)
    if not stored_data:
        print("❌ Encryption ID not found!")
        return
    
    # Get password securely
    password = getpass.getpass("Enter password for decryption: ")
    
    # Verify password
    if not verify_password(password, stored_data["password_hash"]):
        print("❌ Incorrect password! Access denied.")
        return
    
    # Decrypt the text
    try:
        decrypted_text = jlyn_star_decrypt(stored_data["encrypted_data"])
        print(f"\n✅ Decryption successful!")
        print(f"📄 Original text: {decrypted_text}")
    except Exception as e:
        print(f"❌ Decryption failed: {str(e)}")

def list_mode():
    """List all saved encryptions"""
    print("\n📋 SAVED ENCRYPTIONS")
    print("-" * 20)
    
    saved_ids = list_saved_encryptions()
    if not saved_ids:
        print("❌ No saved encryptions found!")
        return
    
    print("Available encryption IDs:")
    for i, data_id in enumerate(saved_ids, 1):
        print(f"  {i}. {data_id}")

if __name__ == "__main__":
    main()