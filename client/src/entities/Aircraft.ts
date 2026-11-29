import * as THREE from 'three';
import { CAMERA, FLIGHT, MATCH, WORLD, type CollisionSphere, type InputPayload } from '@ace-brawl/shared';
import { buildPlaneMesh, type PlaneVisual } from '../graphics/PlaneMeshBuilder';

// Pre-allocated scratch objects — no allocations in update()/updateCamera().
const _planeFwd = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _target = new THREE.Vector3();
const _cross = new THREE.Vector3();
const _delta = new THREE.Quaternion();
const _step = new THREE.Quaternion();
const _rollQ = new THREE.Quaternion();
const _pitchQ = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _desiredPos = new THREE.Vector3();
const _lookAt = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _localFwd = new THREE.Vector3(0, 0, -1);
const _localRight = new THREE.Vector3(1, 0, 0);
const _center = new THREE.Vector3(0, 120, 0);
const _muzzle = new THREE.Vector3();

/** Mouse-aim arcade flight simulation, fully independent of rendering. */
export class Aircraft {
  readonly group: THREE.Group;
  readonly muzzles: readonly THREE.Object3D[];
  readonly pos = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();

  speed = FLIGHT.CRUISE_SPEED;
  throttle = 0.5;
  boostFuel = 1;
  boosting = false;
  braking = false;
  bank = 0;
  hp: number = MATCH.MAX_HP;
  alive = true;
  respawned = false;
  /** Set when the plane strikes an island; main turns this into a death. */
  collided = false;

  private readonly baseQuat = new THREE.Quaternion();
  private readonly visual: PlaneVisual;
  private readonly colliders: readonly CollisionSphere[];
  private readonly spawnPoints: THREE.Vector3[] = [];
  private boostDelay = 0;
  // Start at -Z so the opening view faces the sun in the sky cubemap.
  private spawnIndex = 6;
  /** Manual roll target, clamped like the original design. */
  private manualTarget = 0;

  constructor(scene: THREE.Scene, color: number, colliders: readonly CollisionSphere[]) {
    this.colliders = colliders;
    this.visual = buildPlaneMesh(color);
    this.group = this.visual.group;
    this.muzzles = this.visual.muzzles;
    scene.add(this.group);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.spawnPoints.push(new THREE.Vector3(
        Math.cos(a) * 620,
        WORLD.SPAWN_Y + (i % 3) * 35,
        Math.sin(a) * 620,
      ));
    }
    this.respawn();
    this.respawned = false;
  }

  update(dt: number, input: InputPayload, camera: THREE.PerspectiveCamera): void {
    // --- Aim: project the virtual cursor onto a plane in front of the camera. ---
    camera.getWorldDirection(_camFwd);
    _right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _camUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();

    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    _target.copy(_camFwd)
      .addScaledVector(_right, input.cursorX * tanHalfFov * camera.aspect * FLIGHT.STEER_GAIN)
      .addScaledVector(_camUp, input.cursorY * tanHalfFov * FLIGHT.STEER_GAIN)
      .normalize();

    // --- Steer the unrolled base orientation toward the aim direction. ---
    _planeFwd.copy(_localFwd).applyQuaternion(this.baseQuat);
    _delta.setFromUnitVectors(_planeFwd, _target);
    _step.identity().slerp(_delta, 1 - Math.exp(-FLIGHT.STEER_LAMBDA * dt));
    this.baseQuat.premultiply(_step).normalize();

    // --- Banking: automatic from turn direction, manual from A/D. ---
    _cross.crossVectors(_planeFwd, _target);
    const autoBank = THREE.MathUtils.clamp(-_cross.y * FLIGHT.BANK_PER_TURN, -FLIGHT.MAX_AUTO_BANK, FLIGHT.MAX_AUTO_BANK);
    // Original behaviour: A/D rolls up to a capped manual bank angle, and
    // releasing returns smoothly to the normal turn-based auto bank.
    if (input.roll !== 0) {
      this.manualTarget = THREE.MathUtils.clamp(
        this.manualTarget + input.roll * FLIGHT.MANUAL_BANK_RATE * dt,
        -FLIGHT.MAX_MANUAL_BANK,
        FLIGHT.MAX_MANUAL_BANK,
      );
    } else {
      this.manualTarget = 0;
    }
    const targetBank = input.roll !== 0 ? this.manualTarget : autoBank;
    this.bank += (targetBank - this.bank) * (1 - Math.exp(-FLIGHT.BANK_LAMBDA * dt));

    // --- Throttle / boost. ---
    this.throttle = THREE.MathUtils.clamp(this.throttle + input.throttle * FLIGHT.THROTTLE_RATE * dt, 0, 1);
    this.braking = input.throttle < 0;
    this.boosting = input.boost && this.boostFuel > 0.02;
    if (this.boosting) {
      this.boostFuel = Math.max(0, this.boostFuel - FLIGHT.BOOST_DRAIN * dt);
      this.boostDelay = FLIGHT.BOOST_REGEN_DELAY;
    } else {
      this.boostDelay = Math.max(0, this.boostDelay - dt);
      if (this.boostDelay === 0) {
        this.boostFuel = Math.min(1, this.boostFuel + FLIGHT.BOOST_REGEN * dt);
      }
    }

    let targetSpeed = FLIGHT.MIN_SPEED + this.throttle * (FLIGHT.MAX_SPEED - FLIGHT.MIN_SPEED);
    if (this.boosting) targetSpeed += FLIGHT.BOOST_BONUS;
    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-2.2 * dt));

    // --- Stall: low airspeed drops the nose. Inverted flight sinks slightly. ---
    if (this.speed < FLIGHT.STALL_SPEED) {
      const strength = (FLIGHT.STALL_SPEED - this.speed) / FLIGHT.STALL_SPEED;
      _pitchQ.setFromAxisAngle(_localRight, -strength * FLIGHT.STALL_PITCH_LAMBDA * dt);
      this.baseQuat.multiply(_pitchQ).normalize();
    }
    const inverted = Math.max(0, -Math.cos(this.bank));

    // --- Final visual orientation = heading/pitch + bank about local forward. ---
    _rollQ.setFromAxisAngle(_localFwd, this.bank);
    this.quat.copy(this.baseQuat).multiply(_rollQ).normalize();

    // --- Integrate motion. ---
    _planeFwd.copy(_localFwd).applyQuaternion(this.baseQuat);
    this.velocity.copy(_planeFwd).multiplyScalar(this.speed);
    this.velocity.y -= FLIGHT.INVERTED_SINK * inverted;
    this.pos.addScaledVector(this.velocity, dt);

    this.group.position.copy(this.pos);
    this.group.quaternion.copy(this.quat);
    this.visual.propeller.rotation.z += (9 + this.speed * 0.11) * dt;

    this.resolveCollisions();
  }

  private resolveColliders(): boolean {
    const r = FLIGHT.COLLISION_RADIUS;
    for (const c of this.colliders) {
      const dx = this.pos.x - c.x;
      const dz = this.pos.z - c.z;
      const horizontal = Math.hypot(dx, dz);
      if (c.height === undefined) {
        const dy = this.pos.y - c.y;
        const reach = c.radius + r;
        if (dx * dx + dy * dy + dz * dz < reach * reach) return true;
        continue;
      }
      // Islands are cones: radius tapers linearly from the grassy cap to the tip.
      const depth = c.y - this.pos.y;
      if (depth < -4 || depth > c.height) continue;
      const coneRadius = c.radius * (1 - Math.max(0, depth) / c.height);
      if (horizontal < coneRadius + r) return true;
    }
    return false;
  }

  private resolveCollisions(): void {
    // Hitting the sea is an immediate crash; sky/horizontal limits still warn.
    if (this.pos.y <= WORLD.WATER_Y + 2 || this.resolveColliders()) this.collided = true;
  }

  kill(): void {
    this.alive = false;
    this.hp = 0;
    this.group.visible = false;
  }

  setColor(color: number): void {
    this.visual.bodyMaterials[0].color.setHex(color);
    this.visual.bodyMaterials[1].color.setHex(new THREE.Color(color).multiplyScalar(0.62).getHex());
  }

  respawn(): void {
    this.alive = true;
    this.hp = MATCH.MAX_HP;
    this.collided = false;
    this.group.visible = true;
    this.pos.copy(this.spawnPoints[this.spawnIndex++ % this.spawnPoints.length]);
    _mat.lookAt(this.pos, _center, _worldUp);
    this.baseQuat.setFromRotationMatrix(_mat);
    this.quat.copy(this.baseQuat);
    this.bank = 0;
    this.manualTarget = 0;
    this.speed = FLIGHT.CRUISE_SPEED;
    this.throttle = 0.5;
    this.boostFuel = 1;
    this.boostDelay = 0;
    this.boosting = false;
    this.velocity.set(0, 0, 0);
    this.group.position.copy(this.pos);
    this.group.quaternion.copy(this.quat);
    this.respawned = true;
  }

  updateCamera(camera: THREE.PerspectiveCamera, dt: number, zoom = false): void {
    _desiredPos.set(CAMERA.OFFSET.x, CAMERA.OFFSET.y, CAMERA.OFFSET.z)
      .applyQuaternion(this.quat)
      .add(this.pos);
    camera.position.lerp(_desiredPos, 1 - Math.exp(-CAMERA.POSITION_LAMBDA * dt));

    _lookAt.copy(_localFwd).multiplyScalar(CAMERA.LOOK_AHEAD).applyQuaternion(this.baseQuat).add(this.pos);
    _camUp.set(0, 1, 0).applyQuaternion(this.baseQuat);
    _planeFwd.copy(_localFwd).applyQuaternion(this.baseQuat);
    _rollQ.setFromAxisAngle(_planeFwd, this.bank * CAMERA.ROLL_INHERITANCE);
    _camUp.applyQuaternion(_rollQ);

    _mat.lookAt(camera.position, _lookAt, _camUp);
    _step.setFromRotationMatrix(_mat);
    camera.quaternion.slerp(_step, 1 - Math.exp(-CAMERA.ROTATION_LAMBDA * dt));

    const targetFov = zoom
      ? CAMERA.FOV_ZOOM
      : this.boosting ? CAMERA.FOV_BOOST : this.braking ? CAMERA.FOV_BRAKE : CAMERA.FOV_CRUISE;
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-CAMERA.FOV_LAMBDA * dt));
    camera.updateProjectionMatrix();
  }

  get wingtips(): [THREE.Object3D, THREE.Object3D] {
    return this.visual.wingtips;
  }

  getForward(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(_localFwd).applyQuaternion(this.baseQuat);
  }

  getNosePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, -2.8).applyQuaternion(this.quat).add(this.pos);
  }

  /** Returns the muzzle position of one wing cannon (0 = right, 1 = left). */
  getMuzzlePosition(index: number, out: THREE.Vector3): THREE.Vector3 {
    _muzzle.set(index === 0 ? 1.7 : -1.7, -0.05, -0.5);
    return out.copy(_muzzle).applyQuaternion(this.quat).add(this.pos);
  }
}
