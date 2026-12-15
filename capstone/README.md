## Vault

For my capstone, I built an interactive vault that contains a crystal. The vault door can open, there is a ring that moves around the crystal inside of the vault, and the crystal breaks briefly when there is a surge. I modeled the vault in Blender and used WebGL2 to render and animate the scene

The scene uses my 3D meshes with depth testing, model view projection matrices, a perspective camera, lighting with normals, and textures with UV coordinates. I used an OBJ loader to bring in the blender models. The door, ring, and crystal animations update using delta time.

## Controls

- Drag the mouse to rotate the view
- Scroll or press + / - to zoom in or out
- Press E to trigger the three-second surge
- Press D to open or close the vault door
- Press Space to pause or resume the scene
- Press R to reset the camera angle and zoom

## Reference

- OBJ loader: [webgl-obj-loader](https://github.com/frenchtoast747/webgl-obj-loader)
